import { describe, expect, it, vi } from "vitest";
import {
  CoveredPayment,
  DuplicatePaymentEvidence,
  PaymentForReceipt,
  PaymentReceiptPersistencePort,
  ReceiptProcessingContext,
  TransactionVerificationPersistencePort,
  TransactionVerificationView,
  VerificationDecisionContext,
} from "../src/modules/recharges/application/ports/transaction-verification.ports";
import { ApproveTransactionVerification } from "../src/modules/recharges/application/use-cases/approve-transaction-verification";
import { ProcessTransactionReceiptOcr } from "../src/modules/recharges/application/use-cases/process-transaction-receipt-ocr";
import { RejectTransactionVerification } from "../src/modules/recharges/application/use-cases/reject-transaction-verification";
import { UploadPaymentReceipt } from "../src/modules/recharges/application/use-cases/upload-payment-receipt";
import { AccountType, VerificationIssue, VerificationStatus } from "../src/modules/recharges/domain/recharge.types";
import { MonetaryAmount } from "../src/modules/recharges/domain/value-objects/monetary-amount";
import { TransactionPaymentStatus, TransactionRechargeStatus } from "../src/modules/recharges/domain/model/domain-status";
import { paymentCodes } from "./support/payment-codes";
import { ApplicationError } from "../src/common/errors/application.error";

const fixedDate = new Date("2026-09-09T12:00:00.000Z");

function verification(overrides: Partial<TransactionVerificationView> = {}): TransactionVerificationView {
  return {
    id: "verification-1", receiptId: "receipt-1",
    ocrResultId: "ocr-1", status: VerificationStatus.UNDER_REVIEW, expectedAmount: 1058,
    detectedAmount: 1058, amountMatches: true, issues: [], requiresManualReview: true,
    decidedBy: null, decidedAt: null, reviewReason: null, rejectionReason: null, version: 0, ...overrides,
  };
}

function covered(overrides: Partial<Omit<CoveredPayment, "transaction">> & { transaction?: Partial<CoveredPayment["transaction"]> } = {}): CoveredPayment {
  const { transaction, ...payment } = overrides;
  return {
    id: "payment-1", status: TransactionPaymentStatus.UNDER_REVIEW, expectedAmount: 1058, dueDate: null, version: 3,
    ...payment,
    transaction: {
      id: "transaction-1", code: "TX-a1b2c3d4-0000-4000-8000-000000000001", clientId: "client-1", accountId: "account-1",
      accountTypeSnapshot: AccountType.PREPAID, status: TransactionRechargeStatus.UNDER_REVIEW, version: 2,
      ...transaction,
    },
  };
}

/* Dos recargas pospago del mismo cliente pagadas con una transferencia. */
function groupedPayments(): CoveredPayment[] {
  return [
    covered({ id: "payment-1", expectedAmount: 1190.25, dueDate: new Date("2026-09-01T00:00:00.000Z"),
      transaction: { id: "transaction-1", code: "TX-a1b2c3d4-0000", accountTypeSnapshot: AccountType.POSTPAID, status: TransactionRechargeStatus.COMPLETED } }),
    covered({ id: "payment-2", expectedAmount: 1136.03, dueDate: new Date("2026-10-01T00:00:00.000Z"),
      transaction: { id: "transaction-2", code: "TX-e5f6a7b8-0000", accountTypeSnapshot: AccountType.POSTPAID, status: TransactionRechargeStatus.COMPLETED } }),
  ];
}

function receiptContext(existingVerification: TransactionVerificationView | null = null): ReceiptProcessingContext {
  return {
    clientReference: "AND-3F9A1C7B",
    payments: [covered()],
    receipt: {
      id: "receipt-1", clientId: "client-1", code: "TX-RECEIPT1", originalName: "transfer.png", mimeType: "image/png",
      size: 100, url: "/receipts/transfer.png", checksum: "sha-1", status: "LOADED", version: 0,
    },
    existingVerification,
  };
}

function decisionContext(overrides: Partial<VerificationDecisionContext> = {}): VerificationDecisionContext {
  return {
    payments: [covered()],
    receipt: { ...receiptContext().receipt, status: "PROCESSED", version: 1 },
    ocr: {
      bank: "Banco Local", detectedAmount: 1058, detectedDate: fixedDate,
      transactionCode: "BANK-123", originator: "Cliente", confidence: 98, rawText: "transferencia",
    },
    verification: verification(),
    ...overrides,
  };
}

class MemoryVerificationPersistence implements TransactionVerificationPersistencePort {
  receipt: ReceiptProcessingContext | null = receiptContext();
  decision: VerificationDecisionContext | null = decisionContext();
  duplicates: DuplicatePaymentEvidence = { checksumUsed: false, transactionCodeUsed: false };
  savedEvaluation: Parameters<TransactionVerificationPersistencePort["saveOcrEvaluation"]>[0] | null = null;
  savedFailure: Parameters<TransactionVerificationPersistencePort["saveOcrFailure"]>[0] | null = null;
  approved: Parameters<TransactionVerificationPersistencePort["approveAtomically"]>[0] | null = null;
  rejected: Parameters<TransactionVerificationPersistencePort["rejectAtomically"]>[0] | null = null;
  duplicateQuery: Parameters<TransactionVerificationPersistencePort["findConfirmedDuplicates"]>[0] | null = null;

  async loadReceiptContext() { return this.receipt; }
  async loadVerificationContext() { return this.decision; }
  async findConfirmedDuplicates(input: Parameters<TransactionVerificationPersistencePort["findConfirmedDuplicates"]>[0]) {
    this.duplicateQuery = input;
    return this.duplicates;
  }
  similarTransfer = false;
  similarQuery: Parameters<TransactionVerificationPersistencePort["hasSimilarTransfer"]>[0] | null = null;
  async hasSimilarTransfer(input: Parameters<TransactionVerificationPersistencePort["hasSimilarTransfer"]>[0]) {
    this.similarQuery = input;
    return this.similarTransfer;
  }
  async saveOcrEvaluation(input: Parameters<TransactionVerificationPersistencePort["saveOcrEvaluation"]>[0]) {
    this.savedEvaluation = input;
    return verification({
      id: input.verificationId,
      ocrResultId: input.ocrResultId,
      status: input.evaluation.status,
      detectedAmount: input.extracted.detectedAmount,
      amountMatches: input.evaluation.amountMatches,
      issues: input.evaluation.issues,
    });
  }
  async saveOcrFailure(input: Parameters<TransactionVerificationPersistencePort["saveOcrFailure"]>[0]) {
    this.savedFailure = input;
    return verification({ id: input.verificationId, ocrResultId: input.ocrResultId, detectedAmount: null, amountMatches: null,
      issues: [VerificationIssue.OCR_FAILURE], status: VerificationStatus.UNDER_REVIEW });
  }
  discardResult = false;
  discarded: string | null = null;
  async discardFailedOcr(receiptId: string) {
    this.discarded = receiptId;
    return this.discardResult;
  }
  async listUnreadReceipts() { return []; }
  async approveAtomically(input: Parameters<TransactionVerificationPersistencePort["approveAtomically"]>[0]) {
    this.approved = input;
    return verification({ status: VerificationStatus.APPROVED, decidedBy: input.administratorId, decidedAt: input.decidedAt.toISOString() });
  }
  async rejectAtomically(input: Parameters<TransactionVerificationPersistencePort["rejectAtomically"]>[0]) {
    this.rejected = input;
    return verification({ status: VerificationStatus.REJECTED, decidedBy: input.administratorId,
      decidedAt: input.decidedAt.toISOString(), rejectionReason: input.reason });
  }
}

describe("ProcessTransactionReceiptOcr", () => {
  it("guarda OCR enriquecido y crea una verificacion automatica sin confirmar el pago", async () => {
    const persistence = new MemoryVerificationPersistence();
    const process = vi.fn().mockResolvedValue({
      originalText: "Banco Local 1058.00 BANK-123 Referencia TX-a1b2c3d4", confidence: 98,
      detectedAmounts: [MonetaryAmount.fromMajorUnits(1058)], bank: "Banco Local",
      transactionDate: fixedDate, bankReference: "BANK-123", orderingParty: "Cliente",
    });
    const ids = ["ocr-new", "verification-new"];
    const realtime = { publishVerification: vi.fn() };
    const useCase = new ProcessTransactionReceiptOcr(
      persistence, { process }, { generate: () => ids.shift()! }, undefined, () => fixedDate, realtime,
    );

    const result = await useCase.execute({ receiptId: "receipt-1" });

    expect(result.status).toBe(VerificationStatus.AUTOMATICALLY_VERIFIED);
    expect(persistence.savedEvaluation?.extracted).toMatchObject({
      bank: "Banco Local", detectedAmount: 1058, transactionCode: "BANK-123", confidence: 98,
    });
    expect(persistence.savedEvaluation?.evaluation.issues).toEqual([]);
    expect(persistence.savedFailure).toBeNull();
    expect(persistence.receipt?.payments[0]!.status).toBe("UNDER_REVIEW");
    expect(realtime.publishVerification).toHaveBeenCalledWith({
      eventId: "verification-new:0:payment-1", verificationId: "verification-new", transactionId: "transaction-1",
      accountId: "account-1", status: VerificationStatus.AUTOMATICALLY_VERIFIED,
      paymentStatus: "UNDER_REVIEW", rechargeStatus: "UNDER_REVIEW", reason: null, version: 0,
      occurredAt: fixedDate.toISOString(),
    });
  });

  it("señala el comprobante que no menciona el código de esta transacción", async () => {
    const persistence = new MemoryVerificationPersistence();
    const process = vi.fn().mockResolvedValue({
      originalText: "Banco Local 1058.00 BANK-123", confidence: 98,
      detectedAmounts: [MonetaryAmount.fromMajorUnits(1058)], bank: "Banco Local",
      transactionDate: fixedDate, bankReference: "BANK-123", orderingParty: "Cliente",
    });
    const ids = ["ocr-new", "verification-new"];
    const realtime = { publishVerification: vi.fn() };
    const result = await new ProcessTransactionReceiptOcr(
      persistence, { process }, { generate: () => ids.shift()! }, undefined, () => fixedDate, realtime,
    ).execute({ receiptId: "receipt-1" });

    expect(result.status).toBe(VerificationStatus.UNDER_REVIEW);
    expect(persistence.savedEvaluation?.evaluation.issues).toEqual([VerificationIssue.TRANSACTION_CODE_NOT_FOUND]);
    expect(realtime.publishVerification).toHaveBeenCalledWith(expect.objectContaining({ reason: "El comprobante no menciona la referencia de pago" }));
  });

  it("el código REC- de la recarga no cuenta como referencia: el cliente no lo ve", async () => {
    const persistence = new MemoryVerificationPersistence();
    persistence.receipt = { ...persistence.receipt!, payments: persistence.receipt!.payments.map((payment) => ({ ...payment, transaction: { ...payment.transaction, code: "REC-a1b2c3d4" } })) };
    const process = vi.fn().mockResolvedValue({
      originalText: "Banco Local 1058.00 REC-a1b2c3d4", confidence: 98,
      detectedAmounts: [MonetaryAmount.fromMajorUnits(1058)], bank: "Banco Local",
      transactionDate: fixedDate, bankReference: "BANK-123", orderingParty: "Cliente",
    });
    const ids = ["ocr-new", "verification-new"];
    await new ProcessTransactionReceiptOcr(persistence, { process }, { generate: () => ids.shift()! }, undefined, () => fixedDate).execute({ receiptId: "receipt-1" });

    expect(persistence.savedEvaluation?.evaluation.issues).toEqual([VerificationIssue.TRANSACTION_CODE_NOT_FOUND]);
  });

  it("envia a revision cuando checksum o codigo ya confirmaron otro pago", async () => {
    const persistence = new MemoryVerificationPersistence();
    persistence.duplicates = { checksumUsed: true, transactionCodeUsed: true };
    const useCase = new ProcessTransactionReceiptOcr(persistence, { process: async () => ({
      originalText: "ok", confidence: 99, detectedAmounts: [MonetaryAmount.fromMajorUnits(1058)],
      bank: "Banco", transactionDate: fixedDate, bankReference: "BANK-123", orderingParty: null,
    }) }, { generate: () => "id" }, undefined, () => fixedDate);

    const result = await useCase.execute({ receiptId: "receipt-1" });

    expect(result.status).toBe(VerificationStatus.UNDER_REVIEW);
    expect(result.issues).toEqual(expect.arrayContaining([
      VerificationIssue.DUPLICATE_RECEIPT, VerificationIssue.DUPLICATE_BANK_REFERENCE,
    ]));
  });

  it("avisa de una posible transferencia repetida sin bloquear; sobra si el duplicado ya es seguro", async () => {
    const run = async (duplicates: DuplicatePaymentEvidence) => {
      const persistence = new MemoryVerificationPersistence();
      persistence.similarTransfer = true;
      persistence.duplicates = duplicates;
      const result = await new ProcessTransactionReceiptOcr(persistence, { process: async () => ({
        originalText: "Banco Local 1058.00 AND-3F9A1C7B", confidence: 99,
        detectedAmounts: [MonetaryAmount.fromMajorUnits(1058)],
        bank: "Banco Local", transactionDate: fixedDate, bankReference: null, orderingParty: null,
      }) }, { generate: () => "id" }, undefined, () => fixedDate).execute({ receiptId: "receipt-1" });
      return { persistence, result };
    };

    const { persistence, result } = await run({ checksumUsed: false, transactionCodeUsed: false });
    expect(result.status).toBe(VerificationStatus.UNDER_REVIEW);
    expect(result.issues).toContain(VerificationIssue.POSSIBLE_REPEATED_TRANSFER);
    expect(persistence.similarQuery).toEqual({
      clientId: "client-1", excludeReceiptId: "receipt-1", amounts: [1058], date: fixedDate, transactionCode: null,
    });

    const certain = await run({ checksumUsed: true, transactionCodeUsed: false });
    expect(certain.result.issues).not.toContain(VerificationIssue.POSSIBLE_REPEATED_TRANSFER);
  });

  it("un aviso de transferencia repetida no impide aprobar", async () => {
    const persistence = new MemoryVerificationPersistence();
    persistence.decision = decisionContext({ verification: verification({ issues: [VerificationIssue.POSSIBLE_REPEATED_TRANSFER] }) });
    await new ApproveTransactionVerification(persistence, () => fixedDate)
      .execute({ verificationId: "verification-1", administratorId: "admin-1" });
    expect(persistence.approved).not.toBeNull();
  });

  it("compara el monto con la suma de los pagos agrupados y acepta cualquiera de sus códigos", async () => {
    const persistence = new MemoryVerificationPersistence();
    persistence.receipt = { ...receiptContext(), payments: groupedPayments() };
    const realtime = { publishVerification: vi.fn() };
    const ids = ["ocr-new", "verification-new"];
    const result = await new ProcessTransactionReceiptOcr(persistence, { process: async () => ({
      originalText: "Banco Local 2326.28 BANK-9 Ref TX-e5f6a7b8", confidence: 99,
      detectedAmounts: [MonetaryAmount.fromMajorUnits("2326.28")],
      bank: "Banco Local", transactionDate: fixedDate, bankReference: "BANK-9", orderingParty: null,
    }) }, { generate: () => ids.shift()! }, undefined, () => fixedDate, realtime).execute({ receiptId: "receipt-1" });

    expect(result.status).toBe(VerificationStatus.AUTOMATICALLY_VERIFIED);
    expect(persistence.savedEvaluation?.evaluation).toMatchObject({ amountMatches: true, issues: [] });
    expect(persistence.duplicateQuery).toMatchObject({ excludeReceiptId: "receipt-1" });
    expect(realtime.publishVerification).toHaveBeenCalledTimes(2);
    expect(realtime.publishVerification).toHaveBeenCalledWith(expect.objectContaining({ transactionId: "transaction-2", eventId: "verification-new:0:payment-2" }));
  });

  it("registra el fallo OCR y mantiene el pago en revision", async () => {
    const persistence = new MemoryVerificationPersistence();
    const realtime = { publishVerification: vi.fn() };
    const useCase = new ProcessTransactionReceiptOcr(
      persistence, { process: async () => { throw new Error("PDF no soportado"); } }, { generate: () => "id" },
      undefined, () => fixedDate, realtime,
    );

    const result = await useCase.execute({ receiptId: "receipt-1" });

    expect(result.status).toBe(VerificationStatus.UNDER_REVIEW);
    expect(persistence.savedFailure?.failureReason).toBe("PDF no soportado");
    expect(persistence.receipt?.payments[0]!.status).toBe("UNDER_REVIEW");
    expect(realtime.publishVerification).toHaveBeenCalledWith(expect.objectContaining({
      verificationId: "id", accountId: "account-1", status: VerificationStatus.UNDER_REVIEW,
      reason: "No fue posible leer el comprobante automáticamente",
    }));
  });

  it("es idempotente cuando el comprobante ya tiene verificacion", async () => {
    const existing = verification({ id: "winner" });
    const persistence = new MemoryVerificationPersistence();
    persistence.receipt = receiptContext(existing);
    const process = vi.fn();
    const result = await new ProcessTransactionReceiptOcr(persistence, { process }, { generate: () => "unused" })
      .execute({ receiptId: "receipt-1" });
    expect(result).toBe(existing);
    expect(process).not.toHaveBeenCalled();
    expect(persistence.discarded).toBe("receipt-1");
  });

  it("repite la lectura cuando la anterior fallo y sigue sin resolver", async () => {
    const failed = verification({ id: "failed", status: VerificationStatus.UNDER_REVIEW, issues: [VerificationIssue.OCR_FAILURE] });
    const persistence = new MemoryVerificationPersistence();
    persistence.receipt = receiptContext(failed);
    persistence.discardResult = true;
    const discard = persistence.discardFailedOcr.bind(persistence);
    persistence.discardFailedOcr = async (receiptId: string) => { persistence.receipt = receiptContext(null); return discard(receiptId); };
    const process = vi.fn().mockResolvedValue({
      originalText: "ok", confidence: 99, detectedAmounts: [MonetaryAmount.fromMajorUnits(1058)],
      bank: "Banco", transactionDate: fixedDate, bankReference: "BANK-123", orderingParty: null,
    });
    const ids = ["ocr-retry", "verification-retry"];

    const result = await new ProcessTransactionReceiptOcr(persistence, { process }, { generate: () => ids.shift()! }, undefined, () => fixedDate)
      .execute({ receiptId: "receipt-1" });

    expect(persistence.discarded).toBe("receipt-1");
    expect(process).toHaveBeenCalledTimes(1);
    expect(result.id).toBe("verification-retry");
    expect(persistence.savedEvaluation).not.toBeNull();
  });
});

describe("ApproveTransactionVerification", () => {
  it("delega la aprobacion financiera atomica despues de revalidar antifraude", async () => {
    const persistence = new MemoryVerificationPersistence();
    const realtime = { publishVerification: vi.fn() };
    const result = await new ApproveTransactionVerification(persistence, () => fixedDate, realtime).execute({
      verificationId: "verification-1", administratorId: "admin-1", notes: "Validado",
    });
    expect(result.status).toBe(VerificationStatus.APPROVED);
    expect(persistence.approved).toMatchObject({ administratorId: "admin-1", notes: "Validado", decidedAt: fixedDate });
    expect(realtime.publishVerification).toHaveBeenCalledWith(expect.objectContaining({ verificationId: "verification-1", status: VerificationStatus.APPROVED, paymentStatus: "PAID" }));
  });

  it.each([
    [{ checksumUsed: true, transactionCodeUsed: false }, "RECEIPT_ALREADY_CONFIRMED"],
    [{ checksumUsed: false, transactionCodeUsed: true }, "BANK_REFERENCE_ALREADY_CONFIRMED"],
  ])("bloquea evidencia reutilizada", async (duplicates, code) => {
    const persistence = new MemoryVerificationPersistence();
    persistence.duplicates = duplicates;
    await expect(new ApproveTransactionVerification(persistence).execute({
      verificationId: "verification-1", administratorId: "admin-1",
    })).rejects.toMatchObject({ code });
    expect(persistence.approved).toBeNull();
  });

  it.each([false, null])("permite al administrador resolver manualmente amountMatches=%s", async (amountMatches) => {
    const persistence = new MemoryVerificationPersistence();
    persistence.decision = decisionContext({ verification: verification({ amountMatches }) });
    const result = await new ApproveTransactionVerification(persistence).execute({
      verificationId: "verification-1", administratorId: "admin-1",
    });
    expect(result.status).toBe(VerificationStatus.APPROVED);
    expect(persistence.approved?.context.verification.amountMatches).toBe(amountMatches);
  });
});

describe("ApproveTransactionVerification · pago agrupado", () => {
  it("aprueba todos los pagos de la transferencia y avisa a cada recarga", async () => {
    const persistence = new MemoryVerificationPersistence();
    persistence.decision = decisionContext({ payments: groupedPayments(), verification: verification({ detectedAmount: 2326.28 }) });
    const realtime = { publishVerification: vi.fn() };
    await new ApproveTransactionVerification(persistence, () => fixedDate, realtime).execute({
      verificationId: "verification-1", administratorId: "admin-1",
    });
    expect(persistence.approved?.context.payments.map((payment) => payment.id)).toEqual(["payment-1", "payment-2"]);
    expect(persistence.duplicateQuery).toMatchObject({ excludeReceiptId: "receipt-1" });
    expect(realtime.publishVerification).toHaveBeenCalledTimes(2);
    expect(realtime.publishVerification).toHaveBeenCalledWith(expect.objectContaining({ transactionId: "transaction-2", paymentStatus: "PAID", rechargeStatus: "COMPLETED" }));
  });

  it("si falta dinero, exige un motivo para aprobar", async () => {
    const persistence = new MemoryVerificationPersistence();
    persistence.decision = decisionContext({ payments: groupedPayments(), verification: verification({ detectedAmount: 2300 }) });
    const approve = new ApproveTransactionVerification(persistence);
    await expect(approve.execute({ verificationId: "verification-1", administratorId: "admin-1", notes: "  " }))
      .rejects.toMatchObject({ code: "SHORTFALL_NOTE_REQUIRED" });
    expect(persistence.approved).toBeNull();

    await approve.execute({ verificationId: "verification-1", administratorId: "admin-1", notes: "El cliente paga la diferencia en efectivo" });
    expect(persistence.approved?.notes).toBe("El cliente paga la diferencia en efectivo");
  });

  it.each([2400, null])("con sobrante o sin monto leído (%s) no exige motivo", async (detectedAmount) => {
    const persistence = new MemoryVerificationPersistence();
    persistence.decision = decisionContext({ payments: groupedPayments(), verification: verification({ detectedAmount }) });
    await new ApproveTransactionVerification(persistence).execute({ verificationId: "verification-1", administratorId: "admin-1" });
    expect(persistence.approved).not.toBeNull();
  });

  it("no aprueba si uno de los pagos ya salió de revisión", async () => {
    const persistence = new MemoryVerificationPersistence();
    const [first, second] = groupedPayments();
    persistence.decision = decisionContext({ payments: [first!, { ...second!, status: TransactionPaymentStatus.PAID }] });
    await expect(new ApproveTransactionVerification(persistence).execute({ verificationId: "verification-1", administratorId: "admin-1" }))
      .rejects.toMatchObject({ code: "PAYMENT_NOT_UNDER_REVIEW" });
    expect(persistence.approved).toBeNull();
  });
});

describe("RejectTransactionVerification", () => {
  it("delega rechazo atomico conservando la recarga sin autorizar", async () => {
    const persistence = new MemoryVerificationPersistence();
    const realtime = { publishVerification: vi.fn() };
    const result = await new RejectTransactionVerification(persistence, () => fixedDate, realtime).execute({
      verificationId: "verification-1", administratorId: "admin-1", reason: "Documento alterado",
    });
    expect(result).toMatchObject({ status: VerificationStatus.REJECTED, rejectionReason: "Documento alterado" });
    expect(persistence.rejected?.context.payments[0]!.transaction.status).toBe("UNDER_REVIEW");
    expect(realtime.publishVerification).toHaveBeenCalledWith(expect.objectContaining({ verificationId: "verification-1", status: VerificationStatus.REJECTED, paymentStatus: "REJECTED" }));
  });

  it("en un grupo, cada pago vuelve al estado de su propio vencimiento", async () => {
    const persistence = new MemoryVerificationPersistence();
    persistence.decision = decisionContext({ payments: groupedPayments() });
    const realtime = { publishVerification: vi.fn() };
    await new RejectTransactionVerification(persistence, () => fixedDate, realtime).execute({
      verificationId: "verification-1", administratorId: "admin-1", reason: "La suma no cuadra",
    });
    expect(realtime.publishVerification).toHaveBeenCalledWith(expect.objectContaining({ transactionId: "transaction-1", paymentStatus: "OVERDUE" }));
    expect(realtime.publishVerification).toHaveBeenCalledWith(expect.objectContaining({ transactionId: "transaction-2", paymentStatus: "IN_CREDIT" }));
  });

  it("impide resolver dos veces la misma verificacion", async () => {
    const persistence = new MemoryVerificationPersistence();
    persistence.decision = decisionContext({ verification: verification({ status: VerificationStatus.APPROVED }) });
    await expect(new RejectTransactionVerification(persistence).execute({
      verificationId: "verification-1", administratorId: "admin-1", reason: "No aplica",
    })).rejects.toMatchObject({ code: "VERIFICATION_ALREADY_RESOLVED" });
  });
});

describe("UploadPaymentReceipt", () => {
  const file = { originalName: "new.png", mimeType: "image/png", size: 10, buffer: Buffer.from("image") };
  const stored = { id: "receipt-new", originalName: "new.png", mimeType: "image/png", size: 10, url: "/receipts/new.png", checksum: "sha-new" };

  function memoryReceipts(payments: PaymentForReceipt[]) {
    const state: { saved: Parameters<PaymentReceiptPersistencePort["saveUploadedReceipt"]>[0] | null } = { saved: null };
    const persistence: PaymentReceiptPersistencePort = {
      loadPaymentsForReceipt: async (ids) => payments.filter((payment) => ids.includes(payment.id)),
      saveUploadedReceipt: async (input) => {
        state.saved = input;
        return { ...input.receipt, clientId: input.clientId, status: "LOADED" as const, version: 0 };
      },
    };
    return { persistence, state };
  }
  const postpaid = (id: string, overrides: Partial<PaymentForReceipt> = {}): PaymentForReceipt =>
    ({ id, clientId: "client-1", groupId: null, accountType: AccountType.POSTPAID, status: "IN_CREDIT", version: 1, ...overrides });

  it("permite regularizar un pago rechazado sin ejecutar OCR implicitamente", async () => {
    const { persistence, state } = memoryReceipts([{ id: "payment-1", clientId: "client-1", groupId: null, accountType: AccountType.PREPAID, status: "REJECTED", version: 4 }]);
    const process = vi.fn().mockResolvedValue(stored);
    const result = await new UploadPaymentReceipt(persistence, { process }, paymentCodes("TX-NUEVO001")).execute({ paymentIds: ["payment-1"], clientIds: ["client-1"], file });

    expect(result).toMatchObject({ id: "receipt-new", status: "LOADED" });
    // Cada transferencia nueva es un pago nuevo, con su propio código.
    expect(state.saved).toMatchObject({ clientId: "client-1", payments: [{ id: "payment-1", expectedVersion: 4 }], receipt: { code: "TX-NUEVO001" } });
    expect(process).toHaveBeenCalledOnce();
  });

  it("rechaza comprobantes adicionales para un pago confirmado antes de almacenar el archivo", async () => {
    const { persistence } = memoryReceipts([postpaid("payment-1", { accountType: AccountType.PREPAID, status: "PAID" })]);
    const process = vi.fn();
    await expect(new UploadPaymentReceipt(persistence, { process }, paymentCodes("TX-NUEVO001")).execute({ paymentIds: ["payment-1"], clientIds: ["client-1"], file }))
      .rejects.toMatchObject({ code: "PAYMENT_ALREADY_CONFIRMED" });
    expect(process).not.toHaveBeenCalled();
  });

  it("si el código del pago ya existe, lo intenta con otro y al tercer choque se rinde", async () => {
    const { persistence, state } = memoryReceipts([postpaid("payment-1")]);
    const save = persistence.saveUploadedReceipt;
    const taken = new ApplicationError("PAYMENT_CODE_TAKEN", "ya existe", 409);
    let calls = 0;
    persistence.saveUploadedReceipt = async (input) => { calls += 1; if (calls === 1) throw taken; return save(input); };
    const upload = (codes: ReturnType<typeof paymentCodes>) => new UploadPaymentReceipt(persistence, { process: vi.fn().mockResolvedValue(stored) }, codes)
      .execute({ paymentIds: ["payment-1"], clientIds: ["client-1"], file });

    await upload(paymentCodes("TX-REPETIDO", "TX-LIBRE001"));
    expect(calls).toBe(2);
    expect(state.saved?.receipt.code).toBe("TX-LIBRE001");

    persistence.saveUploadedReceipt = async () => { calls += 1; throw taken; };
    calls = 0;
    await expect(upload(paymentCodes())).rejects.toMatchObject({ code: "PAYMENT_CODE_TAKEN" });
    expect(calls).toBe(3);
  });

  it("una transferencia cubre varias recargas pospago del mismo cliente, en el orden pedido", async () => {
    const { persistence, state } = memoryReceipts([postpaid("payment-1"), postpaid("payment-2", { status: "OVERDUE", version: 7 })]);
    await new UploadPaymentReceipt(persistence, { process: vi.fn().mockResolvedValue(stored) }, paymentCodes())
      .execute({ paymentIds: ["payment-2", "payment-1"], clientIds: ["client-1"], file });
    expect(state.saved?.payments).toEqual([{ id: "payment-2", expectedVersion: 7 }, { id: "payment-1", expectedVersion: 1 }]);
  });

  it("una transferencia paga varias sucursales de la misma empresa y la guarda como de la empresa", async () => {
    const { persistence, state } = memoryReceipts([postpaid("payment-1", { groupId: "empresa-1" }), postpaid("payment-2", { clientId: "client-2", groupId: "empresa-1" })]);
    await new UploadPaymentReceipt(persistence, { process: vi.fn().mockResolvedValue(stored) }, paymentCodes())
      .execute({ paymentIds: ["payment-2", "payment-1"], clientIds: ["client-1", "client-2"], file });
    expect(state.saved).toMatchObject({ clientId: "client-2", clientIds: ["client-2", "client-1"], groupId: "empresa-1" });
  });

  it.each([
    ["un prepago en el grupo", [postpaid("payment-1"), postpaid("payment-2", { accountType: AccountType.PREPAID })], "GROUPED_PAYMENT_POSTPAID_ONLY"],
    ["pagos de dos clientes", [postpaid("payment-1"), postpaid("payment-2", { clientId: "client-2" })], "PAYMENTS_FROM_DIFFERENT_CLIENTS"],
    ["sucursales de empresas distintas", [postpaid("payment-1", { groupId: "empresa-1" }), postpaid("payment-2", { clientId: "client-2", groupId: "empresa-2" })], "PAYMENTS_FROM_DIFFERENT_CLIENTS"],
    ["una sucursal con un cliente suelto", [postpaid("payment-1", { groupId: "empresa-1" }), postpaid("payment-2", { clientId: "client-2" })], "PAYMENTS_FROM_DIFFERENT_CLIENTS"],
    ["un pago ya en otra transferencia abierta", [postpaid("payment-1"), postpaid("payment-2", { status: "UNDER_REVIEW" })], "PAYMENT_DOES_NOT_ACCEPT_RECEIPT"],
  ])("rechaza %s sin guardar el archivo", async (_case, payments, code) => {
    const { persistence, state } = memoryReceipts(payments);
    const process = vi.fn();
    await expect(new UploadPaymentReceipt(persistence, { process }, paymentCodes("TX-NUEVO001")).execute({ paymentIds: ["payment-1", "payment-2"], file }))
      .rejects.toMatchObject({ code, status: 409 });
    expect(process).not.toHaveBeenCalled();
    expect(state.saved).toBeNull();
  });

  it("rechaza un pago repetido, uno inexistente y uno ajeno", async () => {
    const { persistence } = memoryReceipts([postpaid("payment-1"), postpaid("payment-2")]);
    const upload = new UploadPaymentReceipt(persistence, { process: vi.fn() }, paymentCodes());
    await expect(upload.execute({ paymentIds: ["payment-1", "payment-1"], file })).rejects.toMatchObject({ code: "PAYMENT_REPEATED" });
    await expect(upload.execute({ paymentIds: ["payment-1", "payment-9"], file })).rejects.toMatchObject({ code: "PAYMENT_NOT_FOUND" });
    await expect(upload.execute({ paymentIds: ["payment-1"], clientIds: ["client-2"], file })).rejects.toMatchObject({ code: "PAYMENT_NOT_OWNED" });
    await expect(upload.execute({ paymentIds: [], file })).rejects.toMatchObject({ code: "PAYMENT_REQUIRED" });
  });
});
