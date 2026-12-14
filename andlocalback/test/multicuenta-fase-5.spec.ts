import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import { ClientProfileInput } from "../src/modules/clients/domain/client-profile";
import { ManageCompanies } from "../src/modules/clients/application/use-cases/manage-companies";
import { PrismaClientAdminRepository } from "../src/modules/clients/infrastructure/prisma-client-admin.repository";
import { PrismaCompanyRepository } from "../src/modules/clients/infrastructure/prisma-company.repository";
import { planNotifications } from "../src/modules/notifications/domain/notification-catalog";
import { PrismaRecipientDirectory } from "../src/modules/notifications/infrastructure/prisma-recipient.directory";
import { UploadPaymentReceipt } from "../src/modules/recharges/application/use-cases/upload-payment-receipt";
import { AccountType, AdvertisingPlatform, VerificationStatus } from "../src/modules/recharges/domain/recharge.types";
import { PrismaManagerScopeRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-manager-scope.repository";
import { PrismaPhase7QueryRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-phase7-query.repository";
import { PrismaTransactionVerificationRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-transaction-verification.repository";
import { NotFoundException } from "@nestjs/common";
import { ClientAccessPolicy } from "../src/modules/auth/client-access.policy";
import { SecureFilesController } from "../src/modules/auth/secure-files.controller";
import { validRuc } from "./ruc-fixture";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";
import { paymentCodes, testPaymentCode } from "./support/payment-codes";
import { recordingAudit } from "./support/security-audit";

/* Multicuenta, fase 5: una transferencia paga recargas pospago de varias
   sucursales de una misma empresa. */

const credentials = {
  prepare: async (email: string) => ({ username: email.trim().toLowerCase(), temporaryPassword: "Abcd2345Wxyz", passwordHash: "scrypt$s$h" }),
  issue: async (username: string) => ({ username, temporaryPassword: "Wxyz2345Abcd", passwordHash: "scrypt$s$nuevo" }),
};

const postpaid = (name: string, ruc: string): ClientProfileInput => ({
  name, email: `${randomUUID()}@example.test`, ruc, accountType: AccountType.POSTPAID, platforms: [AdvertisingPlatform.META], creditDays: 15, creditLimit: 1000,
});

describe("Multicuenta fase 5 - una transferencia para varias sucursales", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let companies: ManageCompanies;
  let receipts: PrismaTransactionVerificationRepository;
  let queries: PrismaPhase7QueryRepository;
  let scope: PrismaManagerScopeRepository;
  let recipients: PrismaRecipientDirectory;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("multicuenta_fase_5");
    prisma = testPrismaClient(testDatabase.url);
    const repository = new PrismaClientAdminRepository(prisma as PrismaService);
    companies = new ManageCompanies(new PrismaCompanyRepository(prisma as PrismaService), repository, credentials, recordingAudit());
    receipts = new PrismaTransactionVerificationRepository(prisma as PrismaService);
    queries = new PrismaPhase7QueryRepository(prisma as PrismaService);
    scope = new PrismaManagerScopeRepository(prisma as PrismaService);
    recipients = new PrismaRecipientDirectory(prisma as PrismaService);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  async function manager() {
    return prisma.authUser.create({ data: { username: `${randomUUID()}@and.test`, passwordHash: "scrypt$s$h", role: "GESTOR" } });
  }

  async function debt(clientId: string, amount: number) {
    const account = await prisma.account.findFirstOrThrow({ where: { clientId } });
    const suffix = randomUUID().slice(0, 8);
    const transaction = await prisma.rechargeTransaction.create({ data: {
      code: `TX-${suffix}`, idempotencyKey: `idem-${suffix}`, clientId, accountId: account.id, accountTypeSnapshot: "POSTPAGO", rechargeStatus: "COMPLETED",
      pautaAmount: amount, isdAmount: 0, agencyFeeAmount: 0, vatBaseAmount: amount, vatAmount: 0, totalAmount: amount,
      payment: { create: { status: "IN_CREDIT", expectedAmount: amount, dueDate: new Date("2099-01-01T00:00:00.000Z") } },
    }, select: { payment: { select: { id: true } } } });
    return transaction.payment!.id;
  }

  /* Bogati con Norte y Sur, una deuda en cada una y la transferencia que las
     paga juntas, ya leída y en revisión. */
  async function companyTransfer() {
    const ruc = validRuc();
    const company = await companies.create({ name: "Bogati", legalName: "Bogati S.A.", accessEmail: `${randomUUID()}@example.test`, branches: [postpaid("Norte", ruc), postpaid("Sur", ruc)] }, {});
    const north = company.branches[0]!;
    const south = company.branches[1]!;
    const group = await prisma.client.findUniqueOrThrow({ where: { id: north.id }, select: { groupId: true } });
    const southPayment = await debt(south.id, 40);
    const northPayment = await debt(north.id, 60);

    const receiptId = randomUUID();
    const stored = { id: receiptId, originalName: "transferencia.png", mimeType: "image/png", size: 10, url: `/${receiptId}.png`, checksum: receiptId };
    await new UploadPaymentReceipt(receipts, { process: vi.fn().mockResolvedValue(stored) }, paymentCodes())
      .execute({ paymentIds: [southPayment, northPayment], clientIds: [north.id, south.id], file: { originalName: "t.png", mimeType: "image/png", size: 10, buffer: Buffer.from("x") } as never });
    const context = (await receipts.loadReceiptContext(receiptId))!;
    const verificationId = randomUUID();
    await receipts.saveOcrEvaluation({
      context, ocrResultId: randomUUID(), verificationId,
      extracted: { bank: "Banco", detectedAmount: 100, detectedDate: new Date(), transactionCode: `B-${receiptId}`, originator: "Bogati", confidence: 95, rawText: "x" },
      evaluation: { status: VerificationStatus.UNDER_REVIEW, amountMatches: true, issues: [], requiresManualReview: true },
    });
    return { north, south, groupId: group.groupId!, receiptId, verificationId };
  }

  it("guarda la transferencia como de la empresa, dueña la sucursal del primer pago", async () => {
    const { south, groupId, receiptId } = await companyTransfer();

    const receipt = await prisma.paymentReceipt.findUniqueOrThrow({ where: { id: receiptId }, select: { clientId: true, groupId: true, _count: { select: { allocations: true } } } });
    expect(receipt).toEqual({ clientId: south.id, groupId, _count: { allocations: 2 } });
  });

  it("el aviso sale con las dos sucursales y dice a quién avisar", async () => {
    const { north, south, verificationId } = await companyTransfer();

    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { type: "payment.review_required", payload: { path: ["verificationId"], equals: verificationId } } });
    expect(event.payload).toMatchObject({ clientId: south.id, clientIds: [south.id, north.id] });

    const context = (await recipients.contextFor({ clientId: south.id, clientIds: [south.id, north.id] }))!;
    expect(context).toMatchObject({ clientId: null, clientName: "Bogati", branchNames: ["Sur", "Norte"] });
    expect(context.clientUsers).toHaveLength(1);

    const approved = planNotifications({ type: "payment.approved", verificationId, paymentCount: 2, accountType: "POSTPAGO", clientId: south.id, clientIds: [south.id, north.id] } as never, context);
    expect(approved.find((item) => item.recipientUserId === context.clientUsers[0]!.userId)).toMatchObject({ body: "Quedaron pagadas las recargas de Sur y Norte.", branchName: null });
  });

  it("el gestor la ve solo si las dos sucursales son de su cartera", async () => {
    const { north, south, receiptId, verificationId } = await companyTransfer();
    const [mine, other] = [await manager(), await manager()];
    await prisma.client.updateMany({ where: { id: { in: [north.id, south.id] } }, data: { managerId: mine.id } });

    expect(await scope.ownsReceipt(receiptId, mine.id)).toBe(true);
    expect(await scope.ownsVerification(verificationId, mine.id)).toBe(true);
    expect((await queries.listVerifications({ page: 1, pageSize: 50, scope: "ALL", managerId: mine.id })).items.map((item) => item.id)).toContain(verificationId);
    expect((await recipients.contextFor({ clientId: south.id, clientIds: [south.id, north.id] }))?.managerId).toBe(mine.id);

    await prisma.client.update({ where: { id: north.id }, data: { managerId: other.id } });
    expect(await scope.ownsReceipt(receiptId, mine.id)).toBe(false);
    expect(await scope.ownsVerification(verificationId, mine.id)).toBe(false);
    expect((await queries.listVerifications({ page: 1, pageSize: 50, scope: "ALL", managerId: mine.id })).items.map((item) => item.id)).not.toContain(verificationId);
    expect((await recipients.contextFor({ clientId: south.id, clientIds: [south.id, north.id] }))?.managerId).toBeNull();
  });

  /* La evidencia sigue la misma regla que la lista: el gestor de la sucursal
     dueña no abre el comprobante si otra de las que paga no es suya. */
  it("el gestor abre el comprobante solo si las dos sucursales son de su cartera", async () => {
    const { north, south, receiptId } = await companyTransfer();
    const [mine, other] = [await manager(), await manager()];
    await prisma.client.updateMany({ where: { id: { in: [north.id, south.id] } }, data: { managerId: mine.id } });
    const audit = recordingAudit();
    const files = new SecureFilesController(prisma as PrismaService, { put: vi.fn(), get: vi.fn() }, audit, new ClientAccessPolicy(prisma as PrismaService));
    const gestor = { userId: mine.id, username: mine.username, role: "GESTOR" as const, clientId: null, accountId: null, accountType: null };
    const response = { type: vi.fn(), set: vi.fn(), sendFile: vi.fn() };
    /* El archivo de prueba no existe en disco: lo que se mira es si pasó el
       permiso, que queda en la bitácora antes de servirlo. */
    const open = () => files.receiptContent(receiptId, gestor, response as never).catch((error: unknown) => error);

    await open();
    await prisma.client.update({ where: { id: north.id }, data: { managerId: other.id } });
    expect(await open()).toBeInstanceOf(NotFoundException);
    expect(audit.events.map((event) => event.action)).toEqual(["RECEIPT_VIEWED", "RECEIPT_ACCESS_DENIED"]);
  });

  it("en la lista es de la empresa, cada pago dice su sucursal y se encuentra por cualquiera", async () => {
    const { north, verificationId } = await companyTransfer();

    const { items } = await queries.listVerifications({ page: 1, pageSize: 50, scope: "ALL", clientId: north.id });
    const item = items.find((candidate) => candidate.id === verificationId)!;
    expect(item.clientName).toBe("Bogati");
    expect(item.payments.map((payment) => payment.clientName)).toEqual(["Sur", "Norte"]);
  });

  it("lo que hay por pagar, de todas las sucursales y con su nombre", async () => {
    const ruc = validRuc();
    const company = await companies.create({ name: "Bogati", legalName: "Bogati S.A.", accessEmail: `${randomUUID()}@example.test`, branches: [postpaid("Norte", ruc), postpaid("Sur", ruc)] }, {});
    const north = company.branches[0]!;
    const south = company.branches[1]!;
    await debt(north.id, 10);
    await debt(south.id, 20);

    const payable = await queries.listPayablePaymentsByClients([north.id, south.id]);
    expect(payable.map((payment) => [payment.clientName, payment.expectedAmount]).sort()).toEqual([["Norte", 10], ["Sur", 20]]);
  });
});
