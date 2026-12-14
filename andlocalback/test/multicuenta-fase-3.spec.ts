import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import type { AuthPrincipal } from "../src/modules/auth/auth.types";
import { ClientAccessPolicy } from "../src/modules/auth/client-access.policy";
import { requireOwnAccount } from "../src/modules/auth/own-account";
import { ClientProfileInput } from "../src/modules/clients/domain/client-profile";
import { ManageClients } from "../src/modules/clients/application/use-cases/manage-clients";
import { ManageCompanies } from "../src/modules/clients/application/use-cases/manage-companies";
import { PrismaClientAdminRepository } from "../src/modules/clients/infrastructure/prisma-client-admin.repository";
import { PrismaCompanyRepository } from "../src/modules/clients/infrastructure/prisma-company.repository";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { TransactionsGateway } from "../src/modules/recharges/presentation/transactions.gateway";
import { validRuc } from "./ruc-fixture";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";
import { recordingAudit } from "./support/security-audit";

/* Multicuenta, fase 3: un solo portal para todas las sucursales. Lo que una
   persona puede ver u operar sale de sus membresías, no del token. */

const credentials = {
  prepare: async (email: string) => ({ username: email.trim().toLowerCase(), temporaryPassword: "Abcd2345Wxyz", passwordHash: "scrypt$s$h" }),
  issue: async (username: string) => ({ username, temporaryPassword: "Wxyz2345Abcd", passwordHash: "scrypt$s$nuevo" }),
};

const branch = (overrides: Partial<ClientProfileInput> = {}): ClientProfileInput => ({
  name: "Sucursal", email: `${randomUUID()}@example.test`, ruc: validRuc(), accountType: AccountType.PREPAID, platforms: [AdvertisingPlatform.META], creditDays: 0, ...overrides,
});

describe("Multicuenta fase 3 - el portal decide por membresías", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let policy: ClientAccessPolicy;
  let companies: ManageCompanies;
  let clients: ManageClients;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("multicuenta_fase_3");
    prisma = testPrismaClient(testDatabase.url);
    const repository = new PrismaClientAdminRepository(prisma as PrismaService);
    companies = new ManageCompanies(new PrismaCompanyRepository(prisma as PrismaService), repository, credentials, recordingAudit());
    clients = new ManageClients(repository, credentials, recordingAudit());
    policy = new ClientAccessPolicy(prisma as PrismaService);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  /* El principal tal como lo deja el token: la primera sucursal. */
  async function principalOf(username: string): Promise<AuthPrincipal> {
    const user = await prisma.authUser.findUniqueOrThrow({ where: { username } });
    return { userId: user.id, username, role: "CLIENT", clientId: user.clientId, accountId: user.accountId, accountType: user.accountType };
  }

  async function companyWithTwo() {
    const ruc = validRuc();
    const accessEmail = `${randomUUID()}@example.test`;
    const company = await companies.create({ name: "Bogati", legalName: "Bogati S.A.", accessEmail, branches: [branch({ name: "Norte", ruc }), branch({ name: "Sur", ruc, accountType: AccountType.POSTPAID, creditDays: 15, creditLimit: 500 })] }, {});
    const [north, south] = company.branches;
    return { user: await principalOf(accessEmail), north: north!, south: south! };
  }

  it("sin filtro ve todas sus sucursales; con filtro, solo la elegida", async () => {
    const { user, north, south } = await companyWithTwo();

    expect(await policy.clientIds(user)).toEqual([north.id, south.id]);
    expect(await policy.clientIds(user, south.id)).toEqual([south.id]);
    expect((await policy.accessesOf(user)).map((access) => [access.name, access.accountType])).toEqual([["Norte", "PREPAGO"], ["Sur", "POSTPAGO"]]);
  });

  it("una sucursal ajena responde como si no existiera", async () => {
    const { user } = await companyWithTwo();
    const outsider = await clients.create(branch(), {});

    await expect(policy.clientIds(user, outsider.id)).rejects.toMatchObject({ code: "BRANCH_NOT_FOUND", status: 404 });
    await expect(policy.account(user, outsider.account.id)).rejects.toMatchObject({ code: "BRANCH_NOT_FOUND", status: 404 });
  });

  it("una acción va a la sucursal que dice la petición, aunque no sea la del token", async () => {
    const { user, south } = await companyWithTwo();

    expect(await requireOwnAccount(policy, user, south.account.id)).toBe(south.account.id);
  });

  /* Con varias sucursales no se adivina; con una sola, las pantallas abiertas
     antes del cambio siguen funcionando sin decir la cuenta. */
  it("sin cuenta en la petición: se exige con varias sucursales y se deduce con una", async () => {
    const { user } = await companyWithTwo();
    await expect(requireOwnAccount(policy, user, undefined)).rejects.toMatchObject({ code: "ACCOUNT_REQUIRED", status: 400 });

    const single = await clients.create(branch(), {});
    expect(await requireOwnAccount(policy, await principalOf(single.email), undefined)).toBe(single.account.id);
  });

  it("una sucursal dada de baja deja de verse", async () => {
    const { user, north, south } = await companyWithTwo();
    await clients.deactivate(south.id, {});

    expect(await policy.clientIds(user)).toEqual([north.id]);
    await expect(policy.clientIds(user, south.id)).rejects.toMatchObject({ code: "BRANCH_NOT_FOUND" });
  });

  it("el tiempo real escucha todas las sucursales de la persona", async () => {
    const { user, north, south } = await companyWithTwo();
    const gateway = new TransactionsGateway(
      { verify: vi.fn().mockReturnValue({ ...user, exp: Math.floor(Date.now() / 1000) + 900 }) } as never,
      { managerOfClient: vi.fn(), managerOfAccount: vi.fn() } as never,
      { isCurrent: vi.fn().mockResolvedValue(true) } as never,
      policy,
    );
    const join = vi.fn();

    await gateway.handleConnection({ handshake: { auth: { accessToken: "jwt" } }, data: {}, join, disconnect: vi.fn() } as never);

    expect(join.mock.calls.map(([room]) => room)).toEqual([
      `user:${user.userId}`,
      `account:${north.account.id}`, `platforms:client:${north.id}`,
      `account:${south.account.id}`, `platforms:client:${south.id}`,
    ]);
  });
});
