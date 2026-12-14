import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import { clientAccessesOf } from "../src/modules/auth/client-access";
import { ClientProfileInput } from "../src/modules/clients/domain/client-profile";
import { ManageClients } from "../src/modules/clients/application/use-cases/manage-clients";
import { ManageCompanies } from "../src/modules/clients/application/use-cases/manage-companies";
import { PrismaClientAdminRepository } from "../src/modules/clients/infrastructure/prisma-client-admin.repository";
import { PrismaCompanyRepository } from "../src/modules/clients/infrastructure/prisma-company.repository";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { validRuc } from "./ruc-fixture";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";
import { recordingAudit } from "./support/security-audit";

const credentials = {
  prepare: async (email: string) => ({ username: email.trim().toLowerCase(), temporaryPassword: "Abcd2345Wxyz", passwordHash: "scrypt$s$h" }),
  issue: async (username: string) => ({ username, temporaryPassword: "Wxyz2345Abcd", passwordHash: "scrypt$s$nuevo" }),
};

const branch = (overrides: Partial<ClientProfileInput> = {}): ClientProfileInput => ({
  name: "Sucursal", email: `${randomUUID()}@example.test`, ruc: validRuc(), accountType: AccountType.PREPAID, platforms: [AdvertisingPlatform.META], creditDays: 0, ...overrides,
});

describe("Multicuenta fase 2 - empresas contra la base", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let clientsRepository: PrismaClientAdminRepository;
  let companies: ManageCompanies;
  let clients: ManageClients;
  let gestorId: string;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("multicuenta_fase_2");
    prisma = testPrismaClient(testDatabase.url);
    clientsRepository = new PrismaClientAdminRepository(prisma as PrismaService);
    companies = new ManageCompanies(new PrismaCompanyRepository(prisma as PrismaService), clientsRepository, credentials, recordingAudit());
    clients = new ManageClients(clientsRepository, credentials, recordingAudit());
    gestorId = (await prisma.authUser.findFirstOrThrow({ where: { role: "GESTOR", status: "ACTIVE" } })).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  const userOf = (username: string) => prisma.authUser.findUniqueOrThrow({ where: { username } });

  it("crear empresa da de alta todas las sucursales con un solo acceso que entra a todas", async () => {
    const ruc = validRuc();
    const billing = `${randomUUID()}@example.test`;
    const accessEmail = `${randomUUID()}@example.test`;
    const created = await companies.create({
      name: "Bogati",
      legalName: "  Comercial   Bogati S.A.  ",
      accessEmail,
      branches: [branch({ name: "Bogati Norte", ruc, email: billing }), branch({ name: "Bogati Sur", ruc, email: billing, accountType: AccountType.POSTPAID, creditDays: 15, creditLimit: 500 })],
    }, {});

    expect(created.credentials).toEqual({ username: accessEmail, temporaryPassword: "Abcd2345Wxyz" });
    expect(created.accessUsername).toBe(accessEmail);
    expect(created.legalName).toBe("Comercial Bogati S.A.");
    expect(created.branches.map((item) => [item.name, item.ruc, item.account.type, item.company?.name])).toEqual([
      ["Bogati Norte", ruc, "PREPAGO", "Bogati"],
      ["Bogati Sur", ruc, "POSTPAGO", "Bogati"],
    ]);
    const user = await userOf(accessEmail);
    expect(user.mustChangePassword).toBe(true);
    expect((await clientAccessesOf(prisma as PrismaService, user.id)).map((access) => access.clientId)).toEqual(created.branches.map((item) => item.id));
  });

  it("el RUC o el correo de una empresa no los puede usar un cliente suelto ni otra empresa", async () => {
    const ruc = validRuc();
    const email = `${randomUUID()}@example.test`;
    await companies.create({ name: "Primera", legalName: "Primera S.A.", accessEmail: `${randomUUID()}@example.test`, branches: [branch({ ruc, email })] }, {});

    await expect(clients.create(branch({ ruc }), {})).rejects.toMatchObject({ code: "CLIENT_RUC_EXISTS", status: 409 });
    await expect(clients.create(branch({ email }), {})).rejects.toMatchObject({ code: "CLIENT_EMAIL_EXISTS", status: 409 });
    await expect(companies.create({ name: "Otra", legalName: "Otra S.A.", accessEmail: `${randomUUID()}@example.test`, branches: [branch({ ruc })] }, {})).rejects.toMatchObject({ code: "CLIENT_RUC_EXISTS" });
  });

  it("todo o nada: si una sucursal choca, no queda ni la empresa ni el acceso", async () => {
    const taken = await clients.create(branch(), {});
    const accessEmail = `${randomUUID()}@example.test`;
    const before = await prisma.clientGroup.count();

    await expect(companies.create({ name: "A medias", legalName: "A medias S.A.", accessEmail, branches: [branch(), branch({ ruc: taken.ruc! })] }, {})).rejects.toMatchObject({ code: "CLIENT_RUC_EXISTS", details: { branch: 1, field: "ruc" } });

    expect(await prisma.clientGroup.count()).toBe(before);
    expect(await prisma.authUser.findUnique({ where: { username: accessEmail } })).toBeNull();
  });

  it("dos altas a la vez con el mismo RUC: una entra y la otra se rechaza", async () => {
    const ruc = validRuc();
    const results = await Promise.allSettled([clients.create(branch({ ruc }), {}), clients.create(branch({ ruc }), {})]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({ reason: expect.objectContaining({ code: "CLIENT_RUC_EXISTS" }) });
    expect(await prisma.client.count({ where: { ruc } })).toBe(1);
  });

  it("añadir sucursal no crea acceso: la ve quien ya entra a la empresa", async () => {
    const accessEmail = `${randomUUID()}@example.test`;
    const ruc = validRuc();
    const company = await companies.create({ name: "Con dos", legalName: "Con dos S.A.", accessEmail, branches: [branch({ ruc })] }, {});
    const users = await prisma.authUser.count();

    const added = await companies.addBranch(company.id, branch({ name: "Nueva", ruc }), {});

    expect(await prisma.authUser.count()).toBe(users);
    expect(added.company).toEqual({ id: company.id, name: "Con dos", branches: 2 });
    const user = await userOf(accessEmail);
    expect((await clientAccessesOf(prisma as PrismaService, user.id)).map((access) => access.clientId)).toEqual([company.branches[0]!.id, added.id]);
  });

  it("convertir en empresa: el cliente pasa a ser la primera sucursal y sigue entrando con su acceso", async () => {
    const email = `${randomUUID()}@example.test`;
    const client = await clients.create(branch({ email, name: "Cliente de siempre" }), {});

    const company = await companies.convert(client.id, { name: "Grupo", legalName: "Cliente de siempre S.A.", branchName: "Matriz" }, {});

    expect(company.accessUsername).toBe(email);
    expect(company.legalName).toBe("Cliente de siempre S.A.");
    expect(company.branches.map((item) => [item.id, item.name])).toEqual([[client.id, "Matriz"]]);
    const added = await companies.addBranch(company.id, branch({ ruc: client.ruc! }), {});
    const user = await userOf(email);
    expect((await clientAccessesOf(prisma as PrismaService, user.id)).map((access) => access.clientId)).toEqual([client.id, added.id]);
    await expect(companies.convert(client.id, { name: "Otra vez", legalName: "Otra vez S.A." }, {})).rejects.toMatchObject({ code: "CLIENT_ALREADY_IN_COMPANY", status: 409 });
  });

  it("convertir en empresa lleva su libreta de facturación, con su predeterminado, a la empresa", async () => {
    const client = await clients.create(branch({ email: `${randomUUID()}@example.test`, name: "Con libreta" }), {});
    await prisma.billingProfile.create({ data: { id: randomUUID(), clientId: client.id, ruc: "1791122334001", name: "Pérez Hermanos", email: "pagos@perez.ec", isDefault: true } });

    const company = await companies.convert(client.id, { name: "Con libreta", legalName: "Con libreta S.A." }, {});

    expect(await prisma.billingProfile.findMany({ where: { name: "Pérez Hermanos" }, select: { clientId: true, groupId: true, isDefault: true } }))
      .toEqual([{ clientId: null, groupId: company.id, isDefault: true }]);
  });

  it("en una sucursal, cambiar el correo es solo el de facturación; el acceso se cambia desde la empresa", async () => {
    const accessEmail = `${randomUUID()}@example.test`;
    const company = await companies.create({ name: "Correos", legalName: "Correos S.A.", accessEmail, branches: [branch()] }, {});
    const first = company.branches[0]!;

    await clients.update(first.id, { email: `${randomUUID()}@example.test` }, {});
    const user = await userOf(accessEmail);

    const renamed = `${randomUUID()}@example.test`;
    await prisma.refreshSession.create({ data: { userId: user.id, tokenHash: randomUUID(), familyId: randomUUID(), expiresAt: new Date(Date.now() + 60_000) } });
    const updated = await companies.update(company.id, { name: "Correos SA", legalName: "Correos del Ecuador S.A.", accessEmail: renamed }, {});

    expect(updated).toMatchObject({ name: "Correos SA", legalName: "Correos del Ecuador S.A.", accessUsername: renamed });
    await expect(companies.update(company.id, { legalName: " x " }, {})).rejects.toMatchObject({ code: "INVALID_LEGAL_NAME", status: 400 });
    const after = await prisma.authUser.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.username).toBe(renamed);
    expect(after.tokenVersion).toBe(user.tokenVersion + 1);
    expect(await prisma.refreshSession.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
  });

  it("la clave de una sucursal se restablece desde la empresa", async () => {
    const accessEmail = `${randomUUID()}@example.test`;
    const company = await companies.create({ name: "Claves", legalName: "Claves S.A.", accessEmail, branches: [branch()] }, {});

    await expect(clients.resetPassword(company.branches[0]!.id, {})).rejects.toMatchObject({ code: "CLIENT_USES_COMPANY_ACCESS", status: 409 });

    const reset = await companies.resetPassword(company.id, {});
    expect(reset.credentials).toEqual({ username: accessEmail, temporaryPassword: "Wxyz2345Abcd" });
    expect((await userOf(accessEmail)).passwordHash).toBe("scrypt$s$nuevo");
  });

  it("un gestor ve la empresa si alguna sucursal es suya, y solo esas sucursales", async () => {
    const ruc = validRuc();
    const company = await companies.create({ name: "Repartida", legalName: "Repartida S.A.", accessEmail: `${randomUUID()}@example.test`, branches: [branch({ ruc })] }, { managerId: gestorId });
    await companies.addBranch(company.id, branch({ ruc }), {});

    const seen = await companies.get(company.id, { managerId: gestorId });
    expect(seen.branches.map((item) => item.id)).toEqual([company.branches[0]!.id]);
    await expect(companies.get(company.id, { managerId: randomUUID() })).rejects.toMatchObject({ code: "COMPANY_NOT_FOUND", status: 404 });
    await expect(companies.addBranch(company.id, branch({ ruc }), { managerId: randomUUID() })).rejects.toMatchObject({ code: "COMPANY_NOT_FOUND" });
  });

  it("un gestor con solo algunas sucursales no cambia la empresa; con todas, sí", async () => {
    const ruc = validRuc();
    const company = await companies.create({ name: "Compartida", legalName: "Compartida S.A.", accessEmail: `${randomUUID()}@example.test`, branches: [branch({ ruc })] }, { managerId: gestorId });
    expect((await companies.get(company.id, { managerId: gestorId })).manageable).toBe(true);
    await companies.update(company.id, { name: "Toda mía" }, { managerId: gestorId });

    await companies.addBranch(company.id, branch({ ruc }), {});
    const before = await prisma.authUser.findFirstOrThrow({ where: { memberships: { some: { clientId: company.branches[0]!.id } } }, select: { passwordHash: true } });
    expect((await companies.get(company.id, { managerId: gestorId })).manageable).toBe(false);
    const own = (await clientsRepository.list({ managerId: gestorId })).filter((client) => client.company?.id === company.id);
    expect(own.map((client) => client.company?.branches)).toEqual([2]);
    await expect(companies.update(company.id, { name: "Renombrada" }, { managerId: gestorId })).rejects.toMatchObject({ code: "COMPANY_NOT_IN_PORTFOLIO", status: 403 });
    await expect(companies.update(company.id, { accessEmail: `${randomUUID()}@example.test` }, { managerId: gestorId })).rejects.toMatchObject({ code: "COMPANY_NOT_IN_PORTFOLIO" });
    await expect(companies.resetPassword(company.id, { managerId: gestorId })).rejects.toMatchObject({ code: "COMPANY_NOT_IN_PORTFOLIO" });
    expect((await prisma.clientGroup.findUniqueOrThrow({ where: { id: company.id } })).name).toBe("Toda mía");
    expect((await prisma.authUser.findFirstOrThrow({ where: { memberships: { some: { clientId: company.branches[0]!.id } } }, select: { passwordHash: true } })).passwordHash).toBe(before.passwordHash);

    expect((await companies.get(company.id, {})).manageable).toBe(true);
    await expect(companies.update(company.id, { name: "Por el admin" }, {})).resolves.toMatchObject({ name: "Por el admin" });
  });

  it("una empresa sin sucursales o con demasiadas no llega a crear nada", async () => {
    await expect(companies.create({ name: "Vacía", legalName: "Vacía S.A.", accessEmail: `${randomUUID()}@example.test`, branches: [] }, {})).rejects.toMatchObject({ code: "COMPANY_WITHOUT_BRANCHES" });
    await expect(companies.create({ name: "Enorme", legalName: "Enorme S.A.", accessEmail: `${randomUUID()}@example.test`, branches: Array.from({ length: 21 }, () => branch()) }, {})).rejects.toMatchObject({ code: "TOO_MANY_BRANCHES" });
  });
});
