import { Prisma, PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApplicationError } from "../src/common/errors/application.error";
import { PrismaService } from "../src/database/prisma.service";
import { VerificationIssue, VerificationStatus } from "../src/modules/recharges/domain/recharge.types";
import { PrismaPhase7QueryRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-phase7-query.repository";
import { PrismaTransactionVerificationRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-transaction-verification.repository";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";
import { paymentCodes, testPaymentCode } from "./support/payment-codes";

describe("PrismaTransactionVerificationRepository", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let repository: PrismaTransactionVerificationRepository;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("phase3_prisma_verificati");
    prisma = testPrismaClient(testDatabase.url);
    repository = new PrismaTransactionVerificationRepository(prisma as PrismaService);
    await prisma.client.create({ data: { id: "p3-client", name: "Phase 3", email: "phase3@example.test", status: "ACTIVE" } });
    await prisma.account.create({ data: { id: "p3-account", clientId: "p3-client", type: "PREPAGO", status: "ACTIVE" } });
    await prisma.pauta.create({ data: { id: "p3-pauta", clientId: "p3-client", platform: "META", status: "ACTIVE" } });
    await prisma.account.create({ data: { id: "p3-post-account", clientId: "p3-client", type: "POSTPAGO", status: "ACTIVE", creditDays: 30, creditLimit: 10000 } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  it("guarda OCR, verificacion y estado del comprobante atomicamente e idempotente", async () => {
    await createPending("ocr", "hash-ocr");
    const context = (await repository.loadReceiptContext("receipt-ocr"))!;
    const input = {
      context,
      ocrResultId: "ocr-ocr",
      verificationId: "verification-ocr",
      extracted: extracted("BANK-001"),
      evaluation: {
        status: VerificationStatus.AUTOMATICALLY_VERIFIED as const,
        amountMatches: true,
        issues: [] as VerificationIssue[],
        requiresManualReview: false,
      },
    };

    const first = await repository.saveOcrEvaluation(input);
    const retry = await repository.saveOcrEvaluation(input);

    expect(retry.id).toBe(first.id);
    expect(await prisma.ocrResult.count({ where: { receiptId: "receipt-ocr" } })).toBe(1);
    expect(await prisma.transactionVerification.count({ where: { receiptId: "receipt-ocr" } })).toBe(1);
    expect((await prisma.paymentReceipt.findUnique({ where: { id: "receipt-ocr" } }))?.status).toBe("PROCESSED");
  });

  it("un fallo OCR crea revision humana sin rechazar el pago", async () => {
    await createPending("failure", "hash-failure");
    const context = (await repository.loadReceiptContext("receipt-failure"))!;
    const verification = await repository.saveOcrFailure({
      context, ocrResultId: "ocr-failure", verificationId: "verification-failure", failureReason: "imagen ilegible",
    });

    expect(verification.status).toBe(VerificationStatus.UNDER_REVIEW);
    expect(verification.issues).toEqual([VerificationIssue.OCR_FAILURE, VerificationIssue.AMOUNT_NOT_FOUND]);
    expect((await prisma.payment.findUnique({ where: { id: "payment-failure" } }))?.status).toBe("UNDER_REVIEW");
    expect((await prisma.paymentReceipt.findUnique({ where: { id: "receipt-failure" } }))?.status).toBe("FAILED");
  });

  it("una lectura fallida se descarta para repetirla y una ya evaluada no", async () => {
    await createPending("retry", "hash-retry");
    const context = (await repository.loadReceiptContext("receipt-retry"))!;
    await repository.saveOcrFailure({ context, ocrResultId: "ocr-retry", verificationId: "verification-retry", failureReason: "imagen ilegible" });

    expect(await repository.discardFailedOcr("receipt-retry")).toBe(true);
    expect(await prisma.transactionVerification.count({ where: { receiptId: "receipt-retry" } })).toBe(0);
    expect(await prisma.ocrResult.count({ where: { receiptId: "receipt-retry" } })).toBe(0);
    expect((await prisma.paymentReceipt.findUnique({ where: { id: "receipt-retry" } }))?.status).toBe("LOADED");
    expect(await repository.discardFailedOcr("receipt-retry")).toBe(false);

    const fresh = (await repository.loadReceiptContext("receipt-retry"))!;
    expect(fresh.existingVerification).toBeNull();
    await repository.saveOcrEvaluation({
      context: fresh, ocrResultId: "ocr-retry-2", verificationId: "verification-retry-2", extracted: extracted("BANK-RETRY"),
      evaluation: { status: VerificationStatus.AUTOMATICALLY_VERIFIED, amountMatches: true, issues: [], requiresManualReview: false },
    });
    expect(await repository.discardFailedOcr("receipt-retry")).toBe(false);
    expect((await prisma.paymentReceipt.findUnique({ where: { id: "receipt-retry" } }))?.status).toBe("PROCESSED");
  });

  it("carga un comprobante adicional con compare-and-swap sobre el pago", async () => {
    await createPending("upload", "hash-original");
    await prisma.payment.update({ where: { id: "payment-upload" }, data: { status: "REJECTED" } });
    const [payment] = await repository.loadPaymentsForReceipt(["payment-upload"]);
    const receipt = await repository.saveUploadedReceipt({
      clientId: payment!.clientId,
      clientIds: [payment!.clientId],
      groupId: null,
      payments: [{ id: payment!.id, expectedVersion: payment!.version }],
      receipt: { id: "receipt-upload-2", code: testPaymentCode(), originalName: "nuevo.pdf", mimeType: "application/pdf", size: 42, url: "/nuevo.pdf", checksum: "hash-nuevo" },
    });

    expect(receipt).toMatchObject({ id: "receipt-upload-2", status: "LOADED", version: 0 });
    // La transferencia queda del cliente y asignada al pago completo.
    expect(await prisma.paymentReceipt.findUnique({ where: { id: "receipt-upload-2" }, select: { clientId: true } })).toEqual({ clientId: "p3-client" });
    expect(await prisma.paymentReceiptAllocation.findMany({ where: { receiptId: "receipt-upload-2" }, select: { paymentId: true, amount: true } }))
      .toEqual([{ paymentId: "payment-upload", amount: new Prisma.Decimal("132.25") }]);
    await expect(repository.saveUploadedReceipt({
      clientId: payment!.clientId,
      clientIds: [payment!.clientId],
      groupId: null,
      payments: [{ id: payment!.id, expectedVersion: payment!.version }],
      receipt: { id: "receipt-upload-3", code: testPaymentCode(), originalName: "otro.pdf", mimeType: "application/pdf", size: 42, url: "/otro.pdf", checksum: "hash-otro" },
    })).rejects.toMatchObject({ code: "PAYMENT_DOES_NOT_ACCEPT_RECEIPT" });
  });

  it("un código de pago repetido no guarda nada y avisa para reintentar", async () => {
    await createPending("code-taken", "hash-code-taken");
    const taken = (await prisma.paymentReceipt.findFirst({ select: { code: true } }))!.code;
    await prisma.payment.update({ where: { id: "payment-code-taken" }, data: { status: "REJECTED" } });
    const [payment] = await repository.loadPaymentsForReceipt(["payment-code-taken"]);
    await expect(repository.saveUploadedReceipt({
      clientId: payment!.clientId,
      clientIds: [payment!.clientId],
      groupId: null,
      payments: [{ id: payment!.id, expectedVersion: payment!.version }],
      receipt: { id: "receipt-code-taken-2", code: taken, originalName: "n.pdf", mimeType: "application/pdf", size: 1, url: "/n.pdf", checksum: "hash-code-taken-2" },
    })).rejects.toMatchObject({ code: "PAYMENT_CODE_TAKEN", status: 409 });
    // La transacción se deshizo: el pago sigue admitiendo comprobante.
    expect(await prisma.payment.findUnique({ where: { id: "payment-code-taken" }, select: { status: true } })).toEqual({ status: "REJECTED" });
  });

  it("detecta checksum y codigo bancario usados solo en pagos confirmados y excluye la transferencia actual", async () => {
    await createPending("confirmed", "shared-hash");
    await evaluate("confirmed", "SHARED-CODE");
    const decision = (await repository.loadVerificationContext("verification-confirmed"))!;
    await repository.approveAtomically({
      context: decision,
      administratorId: "admin",
      notes: "Comprobante revisado manualmente",
      decidedAt: new Date(),
    });
    expect((await prisma.transactionVerification.findUnique({
      where: { id: "verification-confirmed" },
    }))?.decisionNotes).toBe("Comprobante revisado manualmente");
    expect(await prisma.confirmedPaymentEvidence.findUnique({ where: { verificationId: "verification-confirmed" } })).toMatchObject({
      receiptChecksum: "shared-hash", bankReferenceNormalized: "SHAREDCODE",
    });
    expect(await prisma.verificationDecisionAudit.findFirst({ where: { verificationId: "verification-confirmed" } })).toMatchObject({
      decision: "APPROVE", previousStatus: VerificationStatus.UNDER_REVIEW,
      resultingStatus: VerificationStatus.APPROVED, administratorUserId: "admin",
    });
    await createPending("candidate", "shared-hash");

    expect(await repository.findConfirmedDuplicates({
      excludeReceiptId: "receipt-candidate", checksum: "shared-hash", transactionCode: " shared-code ",
    })).toEqual({ checksumUsed: true, transactionCodeUsed: true });
    expect(await repository.findConfirmedDuplicates({
      excludeReceiptId: "receipt-confirmed", checksum: "shared-hash", transactionCode: "SHARED-CODE",
    })).toEqual({ checksumUsed: false, transactionCodeUsed: false });
  });

  it("aprueba una sola decision concurrente y actualiza pago, transaccion y detalles", async () => {
    await createPending("race", "hash-race");
    await evaluate("race", "RACE-1");
    const context = (await repository.loadVerificationContext("verification-race"))!;
    const results = await Promise.allSettled([
      repository.approveAtomically({ context, administratorId: "admin-a", notes: null, decidedAt: new Date() }),
      repository.rejectAtomically({ context, administratorId: "admin-b", reason: "rechazo concurrente", decidedAt: new Date() }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejection = results.find((result): result is PromiseRejectedResult => result.status === "rejected")!;
    expect(rejection.reason).toBeInstanceOf(ApplicationError);
    expect(rejection.reason.code).toBe("VERIFICATION_ALREADY_RESOLVED");
    const verification = await prisma.transactionVerification.findUnique({ where: { id: "verification-race" } });
    const payment = await prisma.payment.findUnique({ where: { id: "payment-race" } });
    if (verification?.status === VerificationStatus.APPROVED) {
      expect(payment?.status).toBe("PAID");
      expect((await prisma.rechargeTransaction.findUnique({ where: { id: "transaction-race" } }))?.rechargeStatus).toBe("APPROVED");
      expect((await prisma.transactionDetail.findUnique({ where: { id: "detail-race" } }))?.status).toBe("APPROVED");
    } else {
      expect(verification?.status).toBe(VerificationStatus.REJECTED);
      expect(payment?.status).toBe("REJECTED");
      expect((await prisma.rechargeTransaction.findUnique({ where: { id: "transaction-race" } }))?.rechargeStatus).toBe("UNDER_REVIEW");
    }
  });

  it("confirma una sola evidencia cuando dos pagos compiten con la misma referencia normalizada", async () => {
    await createPending("evidence-a", "hash-evidence-a");
    await createPending("evidence-b", "hash-evidence-b");
    await evaluate("evidence-a", "CONCURRENT-777");
    await evaluate("evidence-b", " concurrent 777 ");
    const contextA = (await repository.loadVerificationContext("verification-evidence-a"))!;
    const contextB = (await repository.loadVerificationContext("verification-evidence-b"))!;
    const results = await Promise.allSettled([
      repository.approveAtomically({ context: contextA, administratorId: "admin-a", notes: null, decidedAt: new Date() }),
      repository.approveAtomically({ context: contextB, administratorId: "admin-b", notes: null, decidedAt: new Date() }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.confirmedPaymentEvidence.count({ where: { bankReferenceNormalized: "CONCURRENT777" } })).toBe(1);
    expect(await prisma.verificationDecisionAudit.count({ where: { verificationId: { in: ["verification-evidence-a", "verification-evidence-b"] } } })).toBe(1);
  });

  it("rechaza atomicamente sin autorizar la transaccion", async () => {
    await createPending("reject", "hash-reject");
    await evaluate("reject", "REJECT-1");
    const context = (await repository.loadVerificationContext("verification-reject"))!;
    const result = await repository.rejectAtomically({
      context, administratorId: "admin", reason: "evidencia invalida", decidedAt: new Date(),
    });

    expect(result.status).toBe(VerificationStatus.REJECTED);
    expect((await prisma.payment.findUnique({ where: { id: "payment-reject" } }))?.status).toBe("REJECTED");
    expect((await prisma.paymentReceipt.findUnique({ where: { id: "receipt-reject" } }))?.status).toBe("REJECTED");
    expect((await prisma.rechargeTransaction.findUnique({ where: { id: "transaction-reject" } }))?.rechargeStatus).toBe("UNDER_REVIEW");
    expect((await prisma.transactionDetail.findUnique({ where: { id: "detail-reject" } }))?.status).toBe("REQUESTED");
    expect(await prisma.verificationDecisionAudit.findFirst({ where: { verificationId: "verification-reject" } })).toMatchObject({
      decision: "REJECT", resultingStatus: VerificationStatus.REJECTED,
      rejectionReason: "evidencia invalida", administratorUserId: "admin",
    });
  });

  it("reconoce otra transferencia del cliente con el mismo monto y fecha, salvo rechazada o con otro numero", async () => {
    const date = new Date("2025-03-04T00:00:00.000Z");
    await createPending("similar", "hash-similar");
    await evaluate("similar", "SIM-1");
    await prisma.ocrResult.update({ where: { id: "ocr-similar" }, data: { detectedDate: date, detectedAmount: 2326.28 } });
    const similar = (overrides: Partial<Parameters<typeof repository.hasSimilarTransfer>[0]> = {}) => repository.hasSimilarTransfer({
      clientId: "p3-client", excludeReceiptId: "receipt-other", amounts: [0.41, 2326.28], date, transactionCode: null, ...overrides,
    });

    expect(await similar()).toBe(true);
    expect(await similar({ transactionCode: "sim 1" })).toBe(true);
    expect(await similar({ transactionCode: "SIM-2" })).toBe(false);
    expect(await similar({ amounts: [2326.29] })).toBe(false);
    expect(await similar({ date: new Date("2025-03-05T00:00:00.000Z") })).toBe(false);
    expect(await similar({ clientId: "otro-cliente" })).toBe(false);
    expect(await similar({ excludeReceiptId: "receipt-similar" })).toBe(false);

    const context = (await repository.loadVerificationContext("verification-similar"))!;
    await repository.rejectAtomically({ context, administratorId: "admin", reason: "repetida", decidedAt: new Date() });
    expect(await similar()).toBe(false);
  });

  it("lista solo los comprobantes sin leer, con el pago en revision y pasados de plazo", async () => {
    await createPending("unread", "hash-unread");
    await createPending("unread-read", "hash-unread-read");
    await evaluate("unread-read", "UNREAD-READ");
    await createPending("unread-paid", "hash-unread-paid");
    await prisma.payment.update({ where: { id: "payment-unread-paid" }, data: { status: "PAID" } });
    const later = new Date(Date.now() + 60_000);

    const unread = await repository.listUnreadReceipts(later, 100);
    expect(unread).toContain("receipt-unread");
    expect(unread).not.toContain("receipt-unread-read");
    expect(unread).not.toContain("receipt-unread-paid");
    expect(await repository.listUnreadReceipts(new Date(Date.now() - 60 * 60_000), 100)).not.toContain("receipt-unread");
  });

  async function evaluate(suffix: string, code: string) {
    const context = (await repository.loadReceiptContext(`receipt-${suffix}`))!;
    return repository.saveOcrEvaluation({
      context, ocrResultId: `ocr-${suffix}`, verificationId: `verification-${suffix}`,
      extracted: extracted(code),
      evaluation: { status: VerificationStatus.UNDER_REVIEW, amountMatches: true, issues: [], requiresManualReview: true },
    });
  }

  describe("pago agrupado (pospago)", () => {
    const pastDue = new Date("2026-01-01T00:00:00.000Z");
    const future = new Date("2099-01-01T00:00:00.000Z");

    it("una transferencia reclama todos sus pagos y guarda las asignaciones en el orden pedido", async () => {
      await createPostpaid("g-up-a", 100, future);
      await createPostpaid("g-up-b", 50.5, pastDue, "OVERDUE");
      const payments = await repository.loadPaymentsForReceipt(["payment-g-up-b", "payment-g-up-a"]);
      expect(payments.every((payment) => payment.accountType === "POSTPAGO")).toBe(true);
      const version = (id: string) => payments.find((payment) => payment.id === id)!.version;
      await repository.saveUploadedReceipt({
        clientId: "p3-client",
        clientIds: ["p3-client"],
        groupId: null,
        payments: [{ id: "payment-g-up-b", expectedVersion: version("payment-g-up-b") }, { id: "payment-g-up-a", expectedVersion: version("payment-g-up-a") }],
        receipt: receiptData("receipt-g-up", "hash-g-up"),
      });

      expect(await prisma.payment.count({ where: { id: { in: ["payment-g-up-a", "payment-g-up-b"] }, status: "UNDER_REVIEW" } })).toBe(2);
      const context = (await repository.loadReceiptContext("receipt-g-up"))!;
      expect(context.payments.map((payment) => [payment.id, payment.expectedAmount])).toEqual([["payment-g-up-b", 50.5], ["payment-g-up-a", 100]]);
    });

    it("dos transferencias que comparten un pago a la vez: solo una gana y la otra no deja nada", async () => {
      await createPostpaid("g-race-a", 10, future);
      await createPostpaid("g-race-b", 20, future);
      await createPostpaid("g-race-c", 30, future);
      const loaded = await repository.loadPaymentsForReceipt(["payment-g-race-a", "payment-g-race-b", "payment-g-race-c"]);
      const claim = (ids: string[]) => ids.map((id) => ({ id, expectedVersion: loaded.find((payment) => payment.id === id)!.version }));
      const results = await Promise.allSettled([
        repository.saveUploadedReceipt({ clientId: "p3-client", clientIds: ["p3-client"], groupId: null, payments: claim(["payment-g-race-a", "payment-g-race-b"]), receipt: receiptData("receipt-g-race-1", "hash-g-race-1") }),
        repository.saveUploadedReceipt({ clientId: "p3-client", clientIds: ["p3-client"], groupId: null, payments: claim(["payment-g-race-b", "payment-g-race-c"]), receipt: receiptData("receipt-g-race-2", "hash-g-race-2") }),
      ]);

      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(await prisma.paymentReceiptAllocation.count({ where: { paymentId: "payment-g-race-b" } })).toBe(1);
      expect(await prisma.paymentReceipt.count({ where: { id: { in: ["receipt-g-race-1", "receipt-g-race-2"] } } })).toBe(1);
      expect(await prisma.payment.count({ where: { id: { in: ["payment-g-race-a", "payment-g-race-b", "payment-g-race-c"] }, status: "UNDER_REVIEW" } })).toBe(2);
    });

    it("aprobar paga todos los pagos y libera del cupo la suma; dos aprobaciones a la vez dejan un solo pago", async () => {
      await prisma.account.update({ where: { id: "p3-post-account" }, data: { creditUsed: 500 } });
      await createGrouped("g-ok", [["a", 100.1, future], ["b", 50.25, pastDue]], "hash-g-ok");
      await evaluateGrouped("g-ok", "G-OK-1");
      const context = (await repository.loadVerificationContext("verification-g-ok"))!;
      expect(context.payments).toHaveLength(2);
      const results = await Promise.allSettled([
        repository.approveAtomically({ context, administratorId: "admin-a", notes: null, decidedAt: new Date() }),
        repository.approveAtomically({ context, administratorId: "admin-b", notes: null, decidedAt: new Date() }),
      ]);

      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const paid = await prisma.payment.findMany({ where: { id: { in: ["payment-g-ok-a", "payment-g-ok-b"] } }, orderBy: { id: "asc" }, select: { status: true, confirmedAmount: true } });
      expect(paid).toEqual([
        { status: "PAID", confirmedAmount: new Prisma.Decimal("100.1") },
        { status: "PAID", confirmedAmount: new Prisma.Decimal("50.25") },
      ]);
      expect((await prisma.account.findUnique({ where: { id: "p3-post-account" } }))?.creditUsed).toEqual(new Prisma.Decimal("349.65"));
      expect((await prisma.transactionVerification.findUnique({ where: { id: "verification-g-ok" } }))?.expectedAmount).toEqual(new Prisma.Decimal("150.35"));
      expect(await prisma.outboxEvent.count({ where: { type: "payment.approved", payload: { path: ["verificationId"], equals: "verification-g-ok" } } })).toBe(1);
    });

    it("rechazar devuelve cada pago según su propio vencimiento y no toca el cupo", async () => {
      const before = (await prisma.account.findUnique({ where: { id: "p3-post-account" } }))!.creditUsed;
      await createGrouped("g-no", [["a", 10, future], ["b", 20, pastDue]], "hash-g-no");
      await evaluateGrouped("g-no", "G-NO-1");
      const context = (await repository.loadVerificationContext("verification-g-no"))!;
      await repository.rejectAtomically({ context, administratorId: "admin", reason: "No cuadra", decidedAt: new Date() });

      expect((await prisma.payment.findUnique({ where: { id: "payment-g-no-a" } }))?.status).toBe("IN_CREDIT");
      expect((await prisma.payment.findUnique({ where: { id: "payment-g-no-b" } }))?.status).toBe("OVERDUE");
      expect((await prisma.paymentReceipt.findUnique({ where: { id: "receipt-g-no" } }))?.status).toBe("REJECTED");
      expect((await prisma.account.findUnique({ where: { id: "p3-post-account" } }))?.creditUsed).toEqual(before);
    });

    it("un pago que cambió por fuera bloquea la decisión del grupo entero", async () => {
      await createGrouped("g-stale", [["a", 10, future], ["b", 20, future]], "hash-g-stale");
      await evaluateGrouped("g-stale", "G-STALE-1");
      const context = (await repository.loadVerificationContext("verification-g-stale"))!;
      await prisma.payment.update({ where: { id: "payment-g-stale-b" }, data: { version: { increment: 1 } } });

      await expect(repository.approveAtomically({ context, administratorId: "admin", notes: null, decidedAt: new Date() }))
        .rejects.toMatchObject({ code: "VERIFICATION_ALREADY_RESOLVED" });
      expect(await prisma.payment.count({ where: { id: { in: ["payment-g-stale-a", "payment-g-stale-b"] }, status: "PAID" } })).toBe(0);
    });

    it("las deudas que el cliente puede pagar: pospago en crédito o vencidas, las vencidas primero", async () => {
      await prisma.client.create({ data: { id: "p3-pay-client", name: "Paga", email: "paga@example.test", status: "ACTIVE" } });
      await prisma.account.create({ data: { id: "p3-pay-account", clientId: "p3-pay-client", type: "POSTPAGO", status: "ACTIVE", creditDays: 30, creditLimit: 1000 } });
      const debt = async (suffix: string, status: string, dueDate: Date) => prisma.rechargeTransaction.create({ data: {
        id: `transaction-${suffix}`, code: `TX-${suffix}`, idempotencyKey: `idem-${suffix}`, clientId: "p3-pay-client", accountId: "p3-pay-account",
        accountTypeSnapshot: "POSTPAGO", rechargeStatus: "COMPLETED", pautaAmount: 10, isdAmount: 0, agencyFeeAmount: 0, vatBaseAmount: 10, vatAmount: 0, totalAmount: 10,
        payment: { create: { id: `payment-${suffix}`, status, expectedAmount: 10, dueDate } },
      } });
      await debt("pay-credit", "IN_CREDIT", future);
      await debt("pay-overdue", "OVERDUE", pastDue);
      await debt("pay-review", "UNDER_REVIEW", future);
      await debt("pay-paid", "PAID", pastDue);

      const payable = await new PrismaPhase7QueryRepository(prisma as PrismaService).listPayablePaymentsByClients(["p3-pay-client"]);
      expect(payable.map((payment) => [payment.paymentId, payment.status, payment.transactionCode])).toEqual([
        ["payment-pay-overdue", "OVERDUE", "TX-pay-overdue"],
        ["payment-pay-credit", "IN_CREDIT", "TX-pay-credit"],
      ]);
      expect(await new PrismaPhase7QueryRepository(prisma as PrismaService).listPayablePaymentsByClients(["p3-client"])).not.toContainEqual(expect.objectContaining({ paymentId: "payment-pay-credit" }));
    });

    async function createPostpaid(suffix: string, amount: number, dueDate: Date, status = "IN_CREDIT") {
      await prisma.rechargeTransaction.create({
        data: {
          id: `transaction-${suffix}`, code: `TX-${suffix}`, idempotencyKey: `idem-${suffix}`,
          clientId: "p3-client", accountId: "p3-post-account", accountTypeSnapshot: "POSTPAGO",
          rechargeStatus: "COMPLETED", pautaAmount: amount, isdAmount: 0, agencyFeeAmount: 0,
          vatBaseAmount: amount, vatAmount: 0, totalAmount: amount,
          payment: { create: { id: `payment-${suffix}`, status, expectedAmount: amount, dueDate } },
        },
      });
    }

    async function createGrouped(suffix: string, parts: [string, number, Date][], checksum: string) {
      for (const [part, amount, dueDate] of parts) await createPostpaid(`${suffix}-${part}`, amount, dueDate, "UNDER_REVIEW");
      await prisma.paymentReceipt.create({ data: { ...receiptData(`receipt-${suffix}`, checksum), clientId: "p3-client" } });
      await prisma.paymentReceiptAllocation.createMany({
        data: parts.map(([part, amount], index) => ({ receiptId: `receipt-${suffix}`, paymentId: `payment-${suffix}-${part}`, amount, createdAt: new Date(Date.now() + index) })),
      });
    }

    async function evaluateGrouped(suffix: string, code: string) {
      const context = (await repository.loadReceiptContext(`receipt-${suffix}`))!;
      return repository.saveOcrEvaluation({
        context, ocrResultId: `ocr-${suffix}`, verificationId: `verification-${suffix}`, extracted: extracted(code),
        evaluation: { status: VerificationStatus.UNDER_REVIEW, amountMatches: true, issues: [], requiresManualReview: true },
      });
    }

    function receiptData(id: string, checksum: string) {
      return { id, code: testPaymentCode(), originalName: "transferencia.png", mimeType: "image/png", size: 10, url: `/${id}.png`, checksum };
    }
  });

  async function createPending(suffix: string, checksum: string) {
    await prisma.rechargeTransaction.create({
      data: {
        id: `transaction-${suffix}`, code: `TX-${suffix}`, idempotencyKey: `idem-${suffix}`,
        clientId: "p3-client", accountId: "p3-account", accountTypeSnapshot: "PREPAGO",
        rechargeStatus: "UNDER_REVIEW", pautaAmount: 100, isdAmount: 5, agencyFeeAmount: 10,
        vatBaseAmount: 115, vatAmount: 17.25, totalAmount: 132.25,
        details: { create: { id: `detail-${suffix}`, pautaId: "p3-pauta", platformSnapshot: "META", requestedAmount: 100, isdAmount: 5, agencyFeeAmount: 10, vatBaseAmount: 115, vatAmount: 17.25, totalAmount: 132.25 } },
        payment: { create: { id: `payment-${suffix}`, status: "UNDER_REVIEW", expectedAmount: 132.25, receiptAllocations: { create: { amount: 132.25, receipt: { create: { id: `receipt-${suffix}`, code: testPaymentCode(), client: { connect: { id: "p3-client" } }, originalName: "receipt.png", mimeType: "image/png", size: 10, url: "/receipt.png", checksum } } } } } },
      },
    });
  }

  function extracted(code: string) {
    return { bank: "Banco", detectedAmount: 132.25, detectedDate: new Date(), transactionCode: code, originator: "Cliente", confidence: 95, rawText: "receipt" };
  }
});
