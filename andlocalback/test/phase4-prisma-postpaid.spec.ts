import { PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApplicationError } from "../src/common/errors/application.error";
import { PrismaService } from "../src/database/prisma.service";
import { Payment } from "../src/modules/recharges/domain/entities/payment";
import { Transaction } from "../src/modules/recharges/domain/entities/transaction";
import { PautaStatus, TransactionPaymentStatus, TransactionRechargeStatus } from "../src/modules/recharges/domain/model/domain-status";
import { AccountType, AdvertisingPlatform, VerificationStatus } from "../src/modules/recharges/domain/recharge.types";
import { MonetaryAmount } from "../src/modules/recharges/domain/value-objects/monetary-amount";
import { PrismaPostpaidTransactionRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-postpaid-transaction.repository";
import { PrismaTransactionVerificationRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-transaction-verification.repository";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";
import { paymentCodes, testPaymentCode } from "./support/payment-codes";

describe("persistencia POSTPAGO fase 4", () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let postpaid: PrismaPostpaidTransactionRepository;
  let verification: PrismaTransactionVerificationRepository;

  const clientId = "phase4-client";
  const accountId = "phase4-account";

  beforeAll(async () => {
    /* PostgreSQL de verdad: las reservas de crédito son SQL escrito a mano y
       solo una base real comprueba su dialecto. */
    database = await createTestDatabase("phase4");
    prisma = testPrismaClient(database.url);
    postpaid = new PrismaPostpaidTransactionRepository(prisma as PrismaService);
    verification = new PrismaTransactionVerificationRepository(prisma as PrismaService);
    await prisma.client.create({
      data: { id: clientId, name: "Cliente Phase 4", email: "phase4@example.test", status: "ACTIVE" },
    });
    await prisma.account.create({
      data: { id: accountId, clientId, status: "ACTIVE", type: AccountType.POSTPAID, creditDays: 30, creditLimit: 1500, creditUsed: 0 },
    });
    await prisma.pauta.createMany({ data: [
      { id: "phase4-meta", clientId, platform: AdvertisingPlatform.META, status: PautaStatus.ACTIVE },
      { id: "phase4-google", clientId, platform: AdvertisingPlatform.GOOGLE, status: PautaStatus.ACTIVE },
    ] });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await database.drop();
  });

  it("reserva el total facturable y persiste una sola transaccion con N detalles", async () => {
    const result = await postpaid.savePostpaid(createPostpaidRecord("first", "idem-first", 500, 300));

    expect(result.status).toBe(TransactionRechargeStatus.APPROVED);
    expect(result.details).toHaveLength(2);
    expect(result.payment).toMatchObject({ status: TransactionPaymentStatus.IN_CREDIT, expectedAmount: 1058 });
    expect(result.payment.dueDate).toBe("2026-10-10T12:00:00.000Z");
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("1058.00");
    expect((await prisma.rechargeTransaction.findUnique({ where: { id: result.id } }))?.creditDaysSnapshot).toBe(30);
  });

  it("un retry idempotente no vuelve a reservar credito", async () => {
    const winner = await postpaid.savePostpaid(createPostpaidRecord("retry", "idem-first", 500, 300));

    expect(winner.id).toBe("transaction-first");
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("1058.00");
    expect(await prisma.rechargeTransaction.count({ where: { clientId } })).toBe(1);
  });

  it("rechaza atomicamente cuando el credito vivo ya no alcanza sin crear datos parciales", async () => {
    await expect(postpaid.savePostpaid(createPostpaidRecord("insufficient", "idem-insufficient", 500)))
      .rejects.toMatchObject({ code: "CREDIT_INSUFFICIENT" });

    expect(await prisma.rechargeTransaction.count({ where: { id: "transaction-insufficient" } })).toBe(0);
    expect(await prisma.payment.count({ where: { id: "payment-insufficient" } })).toBe(0);
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("1058.00");
  });

  it("marca vencimientos sobre Payment sin modificar el estado operativo", async () => {
    await prisma.payment.update({
      where: { id: "payment-first" },
      data: { dueDate: new Date("2026-09-01T00:00:00.000Z") },
    });
    await prisma.rechargeTransaction.update({
      where: { id: "transaction-first" }, data: { rechargeStatus: "COMPLETED" },
    });
    await prisma.transactionDetail.updateMany({
      where: { transactionId: "transaction-first" }, data: { status: "COMPLETED" },
    });

    expect(await postpaid.markOverduePayments(new Date("2026-09-10T00:00:00.000Z"))).toEqual({ count: 1, clientIds: [clientId] });
    expect((await prisma.payment.findUnique({ where: { id: "payment-first" } }))?.status).toBe("OVERDUE");
    expect((await prisma.rechargeTransaction.findUnique({ where: { id: "transaction-first" } }))?.rechargeStatus).toBe("COMPLETED");
  });

  it("el contexto cuenta los pagos vencidos de la cuenta", async () => {
    expect((await postpaid.loadPostpaidContext(accountId, new Date("2026-09-10T00:00:00.000Z"))).account?.overduePayments).toBe(1);
  });

  it("una deuda pasada de fecha sigue bloqueando aunque su comprobante esté en revisión", async () => {
    /* Subir un comprobante deja el pago en revisión y lo saca de OVERDUE; si el
       bloqueo mirara el estado, un comprobante falso lo esquivaría. */
    await prisma.payment.update({ where: { id: "payment-first" }, data: { status: "UNDER_REVIEW" } });

    expect((await postpaid.loadPostpaidContext(accountId, new Date("2026-09-10T00:00:00.000Z"))).account?.overduePayments).toBe(1);
    // La misma deuda antes de su fecha límite no bloquea.
    expect((await postpaid.loadPostpaidContext(accountId, new Date("2026-08-31T00:00:00.000Z"))).account?.overduePayments).toBe(0);
  });

  it("aprobar el comprobante POSTPAGO libera credito una vez sin regresar la recarga", async () => {
    await addReceiptAndVerification("first", "approve", "PROCESSED", new Date("2026-09-01T00:00:00.000Z"));
    const context = (await verification.loadVerificationContext("verification-approve"))!;
    await verification.approveAtomically({ context, administratorId: "admin", notes: null, decidedAt: new Date("2026-09-10T00:00:00.000Z") });

    expect((await prisma.payment.findUnique({ where: { id: "payment-first" } }))?.status).toBe("PAID");
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("0.00");
    // Pagada, la deuda deja de bloquear aunque su fecha ya pasó.
    expect((await postpaid.loadPostpaidContext(accountId, new Date("2026-09-10T00:00:00.000Z"))).account?.overduePayments).toBe(0);
    expect((await prisma.rechargeTransaction.findUnique({ where: { id: "transaction-first" } }))?.rechargeStatus).toBe("COMPLETED");
    expect((await prisma.transactionDetail.findFirst({ where: { transactionId: "transaction-first" } }))?.status).toBe("COMPLETED");
    await expect(verification.approveAtomically({ context, administratorId: "admin", notes: null, decidedAt: new Date() }))
      .rejects.toMatchObject({ code: "VERIFICATION_ALREADY_RESOLVED" });
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("0.00");
  });

  it("rechazar evidencia POSTPAGO conserva la obligacion y el estado operativo", async () => {
    const record = createPostpaidRecord("reject", "idem-reject", 100);
    await postpaid.savePostpaid(record);
    await prisma.rechargeTransaction.update({ where: { id: "transaction-reject" }, data: { rechargeStatus: "PROCESSING" } });
    await prisma.transactionDetail.updateMany({ where: { transactionId: "transaction-reject" }, data: { status: "PROCESSING" } });
    await addReceiptAndVerification("reject", "reject", "PROCESSED", new Date("2026-10-10T00:00:00.000Z"));
    const context = (await verification.loadVerificationContext("verification-reject"))!;

    await verification.rejectAtomically({ context, administratorId: "admin", reason: "invalido", decidedAt: new Date("2026-09-10T00:00:00.000Z") });

    expect((await prisma.payment.findUnique({ where: { id: "payment-reject" } }))?.status).toBe("IN_CREDIT");
    // En crédito y antes de su fecha límite: no bloquea; pasada la fecha, sí.
    expect((await postpaid.loadPostpaidContext(accountId, new Date("2026-09-10T00:00:00.000Z"))).account?.overduePayments).toBe(0);
    expect((await postpaid.loadPostpaidContext(accountId, new Date("2026-10-11T00:00:00.000Z"))).account?.overduePayments).toBe(1);
    expect((await prisma.rechargeTransaction.findUnique({ where: { id: "transaction-reject" } }))?.rechargeStatus).toBe("PROCESSING");
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("132.25");
  });

  it("dos reservas concurrentes comparan el credito vivo y solo una puede consumirlo", async () => {
    await prisma.account.update({ where: { id: accountId }, data: { creditLimit: 900, creditUsed: 0 } });
    const results = await Promise.allSettled([
      postpaid.savePostpaid(createPostpaidRecord("race-a", "idem-race-a", 500)),
      postpaid.savePostpaid(createPostpaidRecord("race-b", "idem-race-b", 500)),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected")!;
    expect(rejected.reason).toBeInstanceOf(ApplicationError);
    expect(rejected.reason.code).toBe("CREDIT_INSUFFICIENT");
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("661.25");
    expect(await prisma.rechargeTransaction.count({ where: { id: { in: ["transaction-race-a", "transaction-race-b"] } } })).toBe(1);
  });

  it("dos solicitudes concurrentes con la misma clave observan un solo ganador y una sola reserva", async () => {
    await prisma.account.update({ where: { id: accountId }, data: { creditLimit: 900, creditUsed: 0 } });
    const [first, second] = await Promise.all([
      postpaid.savePostpaid(createPostpaidRecord("same-key-a", "idem-same-key", 500)),
      postpaid.savePostpaid(createPostpaidRecord("same-key-b", "idem-same-key", 500)),
    ]);

    expect(second.id).toBe(first.id);
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("661.25");
    expect(await prisma.rechargeTransaction.count({ where: { idempotencyKey: "idem-same-key" } })).toBe(1);
  });

  it("el limite de credito se compara en centavos exactos, sin margen de punto flotante", async () => {
    // 100.00 de pauta factura exactamente 132.25 (ISD 5% + comision 10%, IVA 15%).
    // Con el limite fijado en ese mismo valor, la reserva cae justo en el borde:
    // debe aceptarse, porque el credito disponible es exactamente el requerido.
    await prisma.account.update({ where: { id: accountId }, data: { creditLimit: 132.25, creditUsed: 0 } });

    await postpaid.savePostpaid(createPostpaidRecord("edge-exact", "idem-edge-exact", 100));

    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("132.25");

    // Y un centavo por encima del limite debe rechazarse.
    await prisma.account.update({ where: { id: accountId }, data: { creditUsed: 0 } });
    await expect(
      postpaid.savePostpaid(createPostpaidRecord("edge-over", "idem-edge-over", 100.01)),
    ).rejects.toMatchObject({ code: "CREDIT_INSUFFICIENT" });
    expect((await prisma.account.findUnique({ where: { id: accountId } }))?.creditUsed?.toFixed(2)).toBe("0.00");
  });

  it("recuerda el vencimiento unos días antes y el mismo día, una sola vez cada uno", async () => {
    const now = new Date("2026-09-10T15:00:00.000Z");
    const result = await postpaid.savePostpaid(createPostpaidRecord("reminder", "idem-reminder", 10, 10));
    await prisma.payment.update({ where: { transactionId: result.id }, data: { dueDate: new Date("2026-09-12T20:00:00.000Z") } });
    const reminders = () => prisma.outboxEvent.findMany({ where: { type: "payment.due_soon" }, orderBy: { occurredAt: "asc" } });

    expect(await postpaid.remindDuePayments(now)).toBe(1);
    expect(await postpaid.remindDuePayments(now)).toBe(0);
    expect((await reminders()).map((event) => event.payload)).toEqual([expect.objectContaining({ transactionId: result.id, daysLeft: 2 })]);

    const dueDay = new Date("2026-09-12T14:00:00.000Z");
    expect(await postpaid.remindDuePayments(dueDay)).toBe(1);
    expect(await postpaid.remindDuePayments(dueDay)).toBe(0);
    expect((await reminders()).at(-1)?.payload).toMatchObject({ daysLeft: 0 });
    expect(await postpaid.markOverduePayments(new Date("2026-09-13T00:00:00.000Z"))).toMatchObject({ count: 1 });
    expect(await postpaid.remindDuePayments(new Date("2026-09-13T00:00:00.000Z"))).toBe(0);
  });

  it("la recarga pospago de una sucursal congela la razón social de su empresa y la sucursal", async () => {
    await prisma.clientGroup.create({ data: { id: "phase4-group", name: "Grupo Phase 4", legalName: "Phase Cuatro S.A." } });
    await prisma.client.update({ where: { id: clientId }, data: { groupId: "phase4-group", ruc: "1790012345001", address: "Quito", phone: "0991234567" } });
    try {
      const result = await postpaid.savePostpaid(createPostpaidRecord("billing", "idem-billing", 10));
      expect(await prisma.rechargeTransaction.findUniqueOrThrow({ where: { id: result.id } })).toMatchObject({
        billingName: "Phase Cuatro S.A.", billingIdType: "RUC", billingId: "1790012345001", billingEmail: "phase4@example.test", billingAddress: "Quito", billingPhone: "0991234567", billingBranch: "Cliente Phase 4",
      });
    } finally {
      await prisma.client.update({ where: { id: clientId }, data: { groupId: null, ruc: null, address: null, phone: null } });
    }
  });

  function createPostpaidRecord(suffix: string, idempotencyKey: string, meta: number, google?: number) {
    const createdAt = new Date("2026-09-10T12:00:00.000Z");
    const details = [{
      id: `detail-meta-${suffix}`,
      pauta: { pautaId: "phase4-meta", platform: AdvertisingPlatform.META, externalAccountId: null },
      requestedAmount: MonetaryAmount.fromMajorUnits(meta),
    }];
    if (google !== undefined) details.push({
      id: `detail-google-${suffix}`,
      pauta: { pautaId: "phase4-google", platform: AdvertisingPlatform.GOOGLE, externalAccountId: null },
      requestedAmount: MonetaryAmount.fromMajorUnits(google),
    });
    const transaction = Transaction.create({
      id: `transaction-${suffix}`, code: `TX-${suffix}`, idempotencyKey, clientId, accountId,
      accountTypeSnapshot: AccountType.POSTPAID, createdAt, details,
    });
    transaction.authorize();
    const payment = Payment.create({
      id: `payment-${suffix}`, transactionId: transaction.id, accountTypeSnapshot: AccountType.POSTPAID,
      expectedAmount: transaction.totals.totalAmount, createdAt, dueDate: new Date("2026-10-10T12:00:00.000Z"),
    });
    return { transaction, payment, billingProfileId: null as string | null };
  }

  async function addReceiptAndVerification(transactionSuffix: string, suffix: string, receiptStatus: string, dueDate: Date) {
    const paymentId = `payment-${transactionSuffix}`;
    const payment = await prisma.payment.update({ where: { id: paymentId }, data: { status: "UNDER_REVIEW", dueDate } });
    await prisma.paymentReceipt.create({ data: {
      id: `receipt-${suffix}`, code: testPaymentCode(), clientId, allocations: { create: { paymentId, amount: payment.expectedAmount } }, originalName: "receipt.png", mimeType: "image/png", size: 10,
      url: `/receipt-${suffix}.png`, checksum: `hash-${suffix}`, status: receiptStatus,
    } });
    await prisma.transactionVerification.create({ data: {
      id: `verification-${suffix}`,
      receiptId: `receipt-${suffix}`, status: VerificationStatus.UNDER_REVIEW,
      expectedAmount: (await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).expectedAmount,
      issues: "[]", requiresManualReview: true,
    } });
  }
});
