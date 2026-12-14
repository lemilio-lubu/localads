import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import { ClientProfileInput } from "../src/modules/clients/domain/client-profile";
import { ManageClients } from "../src/modules/clients/application/use-cases/manage-clients";
import { ManageCompanies } from "../src/modules/clients/application/use-cases/manage-companies";
import { PrismaClientAdminRepository } from "../src/modules/clients/infrastructure/prisma-client-admin.repository";
import { PrismaCompanyRepository } from "../src/modules/clients/infrastructure/prisma-company.repository";
import { planNotifications } from "../src/modules/notifications/domain/notification-catalog";
import { PrismaEmailRecipientDirectory } from "../src/modules/notifications/infrastructure/prisma-email-recipient.directory";
import { PrismaNotificationStore } from "../src/modules/notifications/infrastructure/prisma-notification.store";
import { PrismaRecipientDirectory } from "../src/modules/notifications/infrastructure/prisma-recipient.directory";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { validRuc } from "./ruc-fixture";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";
import { recordingAudit } from "./support/security-audit";

/* Multicuenta, fase 4: los avisos de una sucursal llegan a quien entra a
   ella por su membresía, dicen de qué sucursal son y el correo va a la
   persona. */

const credentials = {
  prepare: async (email: string) => ({ username: email.trim().toLowerCase(), temporaryPassword: "Abcd2345Wxyz", passwordHash: "scrypt$s$h" }),
  issue: async (username: string) => ({ username, temporaryPassword: "Wxyz2345Abcd", passwordHash: "scrypt$s$nuevo" }),
};

const branch = (overrides: Partial<ClientProfileInput> = {}): ClientProfileInput => ({
  name: "Sucursal", email: `${randomUUID()}@example.test`, ruc: validRuc(), accountType: AccountType.PREPAID, platforms: [AdvertisingPlatform.META], creditDays: 0, ...overrides,
});

describe("Multicuenta fase 4 - avisos con sucursal", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let companies: ManageCompanies;
  let clients: ManageClients;
  let recipients: PrismaRecipientDirectory;
  let emails: PrismaEmailRecipientDirectory;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("multicuenta_fase_4");
    prisma = testPrismaClient(testDatabase.url);
    const repository = new PrismaClientAdminRepository(prisma as PrismaService);
    companies = new ManageCompanies(new PrismaCompanyRepository(prisma as PrismaService), repository, credentials, recordingAudit());
    clients = new ManageClients(repository, credentials, recordingAudit());
    recipients = new PrismaRecipientDirectory(prisma as PrismaService);
    emails = new PrismaEmailRecipientDirectory(prisma as PrismaService);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  async function companyWithTwo() {
    const ruc = validRuc();
    const accessEmail = `${randomUUID()}@example.test`;
    const company = await companies.create({ name: "Bogati", legalName: "Bogati S.A.", accessEmail, branches: [branch({ name: "Norte", ruc }), branch({ name: "Sur", ruc, accountType: AccountType.POSTPAID, creditDays: 15, creditLimit: 500 })] }, {});
    const [north, south] = company.branches;
    const user = await prisma.authUser.findUniqueOrThrow({ where: { username: accessEmail } });
    return { user, accessEmail, north: north!, south: south! };
  }

  it("el aviso de una sucursal llega a quien entra a ella, con el tipo de esa sucursal", async () => {
    const { user, north, south } = await companyWithTwo();

    expect((await recipients.contextFor({ clientId: south.id }))?.clientUsers).toEqual([{ userId: user.id, accountType: "POSTPAGO", branches: 2 }]);
    expect((await recipients.contextFor({ clientId: north.id }))?.clientUsers).toEqual([{ userId: user.id, accountType: "PREPAGO", branches: 2 }]);
  });

  it("abre el aviso en su sucursal, la nombra y lo guarda así en la campana", async () => {
    const { user, south } = await companyWithTwo();
    const context = (await recipients.contextFor({ clientId: south.id }))!;
    const planned = planNotifications({ type: "payment.due_soon", paymentId: "p-1", transactionId: "tx-1", daysLeft: 2 }, context);

    const store = new PrismaNotificationStore(prisma as PrismaService);
    const [created] = await store.insert("payment.due_soon", `outbox:${randomUUID()}`, planned);
    expect(created).toMatchObject({ recipientUserId: user.id, linkPath: `/flex/facturas?sucursal=${south.id}`, branchName: "Sur" });
    const { items } = await store.list(user.id, { cursor: null, limit: 10, unreadOnly: false });
    expect(items[0]).toMatchObject({ clientId: south.id, branchName: "Sur" });
  });

  it("quien deja de entrar a la sucursal deja de recibir sus avisos", async () => {
    const { user, south } = await companyWithTwo();
    await prisma.clientMembership.updateMany({ where: { userId: user.id, clientId: south.id }, data: { status: "REVOKED", revokedAt: new Date() } });

    expect((await recipients.contextFor({ clientId: south.id }))?.clientUsers).toEqual([]);
  });

  it("el correo de una empresa va a la persona; el de un cliente suelto, al de siempre", async () => {
    const { user, accessEmail } = await companyWithTwo();
    const solo = await clients.create(branch({ name: "Ferretería Andes" }), {});
    const soloUser = await prisma.authUser.findFirstOrThrow({ where: { memberships: { some: { clientId: solo.id } } } });

    const found = await emails.forUsers([user.id, soloUser.id]);
    expect(found).toEqual(expect.arrayContaining([
      { userId: user.id, role: "CLIENT", email: accessEmail, name: "Bogati" },
      { userId: soloUser.id, role: "CLIENT", email: solo.email, name: "Ferretería Andes" },
    ]));
  });
});
