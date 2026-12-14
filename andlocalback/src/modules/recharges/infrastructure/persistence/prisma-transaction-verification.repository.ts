import { isPaymentCodeCollision, paymentCodeTaken } from "./payment-code-collision";
import { Injectable } from "@nestjs/common";
import { Prisma } from "../../../../database/prisma-client";
import { ApplicationError } from "../../../../common/errors/application.error";
import { appendBusinessEvents } from "../../../../common/events/outbox";
import { PrismaService } from "../../../../database/prisma.service";
import { VerificationIssue, VerificationStatus } from "../../domain/recharge.types";
import { AccountType } from "../../domain/recharge.types";
import { TransactionPaymentStatus, TransactionRechargeStatus } from "../../domain/model/domain-status";
import { MonetaryAmount } from "../../domain/value-objects/monetary-amount";
import { paymentStatusAfterRejection } from "../../domain/policies/receipt-allocation.policy";
import {
  CoveredPayment,
  DuplicatePaymentEvidence,
  ExtractedTransactionReceiptData,
  PaymentReceiptPersistencePort,
  ReceiptProcessingContext,
  TransactionReceiptSnapshot,
  TransactionVerificationIssue,
  TransactionVerificationPersistencePort,
  TransactionVerificationStatus,
  TransactionVerificationView,
  VerificationDecisionContext,
} from "../../application/ports/transaction-verification.ports";

/* Orden estable de los pagos de una transferencia: el que eligió el cliente. */
const allocationOrder = [{ createdAt: "asc" }, { id: "asc" }] satisfies Prisma.PaymentReceiptAllocationOrderByWithRelationInput[];

const receiptContextInclude = {
  allocations: {
    include: { payment: { include: { transaction: { include: { client: { select: { paymentReference: true } } } } } } },
    orderBy: allocationOrder,
  },
  verification: true,
} satisfies Prisma.PaymentReceiptInclude;

const verificationContextInclude = {
  receipt: { include: { allocations: { include: { payment: { include: { transaction: true } } }, orderBy: allocationOrder } } },
  ocrResult: true,
} satisfies Prisma.TransactionVerificationInclude;

@Injectable()
export class PrismaTransactionVerificationRepository
implements TransactionVerificationPersistencePort, PaymentReceiptPersistencePort {
  constructor(private readonly prisma: PrismaService) {}

  async loadReceiptContext(receiptId: string): Promise<ReceiptProcessingContext | null> {
    const record = await this.prisma.paymentReceipt.findUnique({
      where: { id: receiptId },
      include: receiptContextInclude,
    });
    if (!record) return null;
    const payments = record.allocations.map((allocation) => toCoveredPayment(allocation.payment));
    if (payments.length === 0) throw conflict("RECEIPT_WITHOUT_PAYMENTS", "El comprobante no cubre ningun pago");
    return {
      clientReference: record.allocations[0]!.payment.transaction.client.paymentReference,
      payments,
      receipt: toReceiptSnapshot(record),
      existingVerification: record.verification ? toVerificationView(record.verification) : null,
    };
  }

  async loadVerificationContext(verificationId: string): Promise<VerificationDecisionContext | null> {
    const record = await this.prisma.transactionVerification.findUnique({
      where: { id: verificationId },
      include: verificationContextInclude,
    });
    if (!record) return null;
    const payments = record.receipt.allocations.map((allocation) => toCoveredPayment(allocation.payment));
    if (payments.length === 0) throw conflict("RECEIPT_WITHOUT_PAYMENTS", "El comprobante no cubre ningun pago");
    return {
      payments,
      receipt: toReceiptSnapshot(record.receipt),
      ocr: record.ocrResult ? toExtractedData(record.ocrResult) : null,
      verification: toVerificationView(record),
    };
  }

  async findConfirmedDuplicates(input: {
    excludeReceiptId: string;
    checksum: string;
    transactionCode: string | null;
  }): Promise<DuplicatePaymentEvidence> {
    const normalizedCode = normalizeBankReference(input.transactionCode);
    const [receipt, code] = await Promise.all([
      this.prisma.confirmedPaymentEvidence.findFirst({
        where: { receiptChecksum: input.checksum, receiptId: { not: input.excludeReceiptId } },
        select: { id: true },
      }),
      normalizedCode
        ? this.prisma.confirmedPaymentEvidence.findFirst({
          where: { bankReferenceNormalized: normalizedCode, receiptId: { not: input.excludeReceiptId } },
          select: { id: true },
        })
        : Promise.resolve(null),
    ]);
    return { checksumUsed: receipt !== null, transactionCodeUsed: code !== null };
  }

  async hasSimilarTransfer(input: Parameters<TransactionVerificationPersistencePort["hasSimilarTransfer"]>[0]) {
    const similar = await this.prisma.ocrResult.findMany({
      where: {
        detectedAmount: { in: input.amounts.map((amount) => new Prisma.Decimal(amount)) },
        detectedDate: input.date,
        receipt: {
          clientId: input.clientId,
          id: { not: input.excludeReceiptId },
          verification: { is: { status: { not: VerificationStatus.REJECTED } } },
        },
      },
      select: { detectedTransactionCode: true },
    });
    const code = normalizeBankReference(input.transactionCode);
    return similar.some((other) => {
      const otherCode = normalizeBankReference(other.detectedTransactionCode);
      return !code || !otherCode || code === otherCode;
    });
  }

  async saveOcrEvaluation(input: Parameters<TransactionVerificationPersistencePort["saveOcrEvaluation"]>[0]) {
    const existing = await this.findExistingVerification(input.context.receipt.id);
    if (existing) return existing;
    try {
      return await this.prisma.$transaction(async (database) => {
        await assertProcessingContext(database, input.context);
        await claimReceipt(database, input.context.receipt, "PROCESSED");
        const ocr = await database.ocrResult.create({
          data: toOcrCreate(input.ocrResultId, input.context.receipt.id, input.extracted, null),
        });
        const verification = await database.transactionVerification.create({
          data: {
            id: input.verificationId,
            receiptId: input.context.receipt.id,
            ocrResultId: ocr.id,
            status: input.evaluation.status,
            expectedAmount: coveredTotal(input.context.payments),
            detectedAmount: decimalOrNull(input.extracted.detectedAmount),
            amountMatches: input.evaluation.amountMatches,
            issues: JSON.stringify(input.evaluation.issues),
            requiresManualReview: input.evaluation.requiresManualReview,
          },
        });
        await appendBusinessEvents(database, { type: "payment.review_required", ...coveredClients(input.context), verificationId: verification.id, paymentCount: input.context.payments.length, ocrFailed: false });
        return toVerificationView(verification);
      });
    } catch (error) {
      if (isUniqueError(error)) {
        const winner = await this.findExistingVerification(input.context.receipt.id);
        if (winner) return winner;
      }
      throw error;
    }
  }

  async saveOcrFailure(input: Parameters<TransactionVerificationPersistencePort["saveOcrFailure"]>[0]) {
    const existing = await this.findExistingVerification(input.context.receipt.id);
    if (existing) return existing;
    try {
      return await this.prisma.$transaction(async (database) => {
        await assertProcessingContext(database, input.context);
        await claimReceipt(database, input.context.receipt, "FAILED");
        const ocr = await database.ocrResult.create({
          data: toOcrCreate(input.ocrResultId, input.context.receipt.id, emptyExtractedData(), input.failureReason),
        });
        const verification = await database.transactionVerification.create({
          data: {
            id: input.verificationId,
            receiptId: input.context.receipt.id,
            ocrResultId: ocr.id,
            status: VerificationStatus.UNDER_REVIEW,
            expectedAmount: coveredTotal(input.context.payments),
            issues: JSON.stringify([VerificationIssue.OCR_FAILURE, VerificationIssue.AMOUNT_NOT_FOUND]),
            requiresManualReview: true,
          },
        });
        await appendBusinessEvents(database, { type: "payment.review_required", ...coveredClients(input.context), verificationId: verification.id, paymentCount: input.context.payments.length, ocrFailed: true });
        return toVerificationView(verification);
      });
    } catch (error) {
      if (isUniqueError(error)) {
        const winner = await this.findExistingVerification(input.context.receipt.id);
        if (winner) return winner;
      }
      throw error;
    }
  }

  async discardFailedOcr(receiptId: string) {
    return this.prisma.$transaction(async (database) => {
      const verification = await database.transactionVerification.findUnique({
        where: { receiptId },
        include: { receipt: { select: { status: true, version: true } }, _count: { select: { decisionAudits: true } } },
      });
      if (!verification || verification.status !== VerificationStatus.UNDER_REVIEW || verification.receipt.status !== "FAILED" || verification._count.decisionAudits > 0) return false;
      await database.transactionVerification.delete({ where: { id: verification.id } });
      if (verification.ocrResultId) await database.ocrResult.delete({ where: { id: verification.ocrResultId } });
      const reset = await database.paymentReceipt.updateMany({
        where: { id: receiptId, status: "FAILED", version: verification.receipt.version },
        data: { status: "LOADED", version: { increment: 1 } },
      });
      if (reset.count !== 1) throw conflict("RECEIPT_ALREADY_PROCESSED", "El comprobante cambio concurrentemente");
      return true;
    });
  }

  async listUnreadReceipts(uploadedBefore: Date, limit: number) {
    const receipts = await this.prisma.paymentReceipt.findMany({
      where: { status: "LOADED", createdAt: { lte: uploadedBefore }, verification: { is: null }, allocations: { some: { payment: { status: "UNDER_REVIEW" } } } },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true },
    });
    return receipts.map((receipt) => receipt.id);
  }

  async approveAtomically(input: Parameters<TransactionVerificationPersistencePort["approveAtomically"]>[0]) {
    return this.decide(input.context, async (database) => {
      // Re-check inside the same financial transaction. The application check
      // gives a useful early response, while this closes the race in which a
      // different payment confirms the evidence immediately afterwards.
      const duplicates = await findConfirmedDuplicatesInTransaction(database, {
        excludeReceiptId: input.context.receipt.id,
        checksum: input.context.receipt.checksum,
        transactionCode: input.context.ocr?.transactionCode ?? null,
      });
      if (duplicates.checksumUsed) {
        throw conflict("RECEIPT_ALREADY_CONFIRMED", "El comprobante ya confirmo otro pago");
      }
      if (duplicates.transactionCodeUsed) {
        throw conflict("BANK_REFERENCE_ALREADY_CONFIRMED", "El codigo bancario ya confirmo otro pago");
      }
      await database.confirmedPaymentEvidence.create({
        data: {
          receiptId: input.context.receipt.id,
          verificationId: input.context.verification.id,
          receiptChecksum: input.context.receipt.checksum,
          bankReferenceNormalized: normalizeBankReference(input.context.ocr?.transactionCode ?? null),
          confirmedAt: input.decidedAt,
        },
      });
      await database.verificationDecisionAudit.create({
        data: {
          verificationId: input.context.verification.id,
          previousStatus: input.context.verification.status,
          resultingStatus: VerificationStatus.APPROVED,
          decision: "APPROVE",
          administratorUserId: input.administratorId,
          notes: input.notes,
          createdAt: input.decidedAt,
        },
      });
      const verification = await database.transactionVerification.update({
        where: { id: input.context.verification.id },
        data: {
          status: VerificationStatus.APPROVED, decidedBy: input.administratorId, decidedAt: input.decidedAt,
          decisionNotes: input.notes, reviewReason: null,
          version: input.context.verification.version + 1,
        },
      });
      // Cada pago queda confirmado por su propio monto. Son pocas filas (las
      // deudas abiertas de un cliente) y cada una lleva un valor distinto.
      for (const payment of input.context.payments) {
        await database.payment.update({
          where: { id: payment.id },
          data: {
            status: "PAID", confirmedAmount: new Prisma.Decimal(payment.expectedAmount),
            confirmedAt: input.decidedAt, version: { increment: 1 },
          },
        });
      }
      const prepaid = input.context.payments.filter((payment) => payment.transaction.accountTypeSnapshot === AccountType.PREPAID);
      if (prepaid.length > 0) {
        const transactionIds = prepaid.map((payment) => payment.transaction.id);
        await database.rechargeTransaction.updateMany({
          where: { id: { in: transactionIds } },
          data: { rechargeStatus: "APPROVED", version: { increment: 1 } },
        });
        await database.transactionDetail.updateMany({
          where: { transactionId: { in: transactionIds }, status: "REQUESTED" },
          data: { status: "APPROVED", version: { increment: 1 } },
        });
      }
      // The credit is reserved when the POSTPAGO transaction is created and
      // released only after its payment is actually confirmed. Operational
      // recharge/detail states are intentionally untouched.
      // La liberación opera en centavos enteros, para que el crédito devuelto
      // sea exactamente el reservado: la suma de todos los pagos cubiertos.
      for (const [accountId, releasedCents] of postpaidCentsByAccount(input.context.payments)) {
        // Nombres entre comillas (PostgreSQL pasa a minúsculas los que no las
        // llevan) y GREATEST, el máximo de dos valores en PostgreSQL.
        await database.$executeRaw`
          UPDATE "Account"
          SET "creditUsed" = GREATEST(0, CAST(ROUND("creditUsed" * 100) AS BIGINT) - ${releasedCents}) / 100.0
          WHERE "id" = ${accountId}
        `;
      }
      await appendBusinessEvents(database, {
        type: "payment.approved", ...coveredClients(input.context), verificationId: verification.id,
        paymentCount: input.context.payments.length, accountType: input.context.payments[0]!.transaction.accountTypeSnapshot,
        actorUserId: input.administratorId,
      });
      return toVerificationView(verification);
    });
  }

  async rejectAtomically(input: Parameters<TransactionVerificationPersistencePort["rejectAtomically"]>[0]) {
    return this.decide(input.context, async (database) => {
      await database.verificationDecisionAudit.create({
        data: {
          verificationId: input.context.verification.id,
          previousStatus: input.context.verification.status,
          resultingStatus: VerificationStatus.REJECTED,
          decision: "REJECT",
          administratorUserId: input.administratorId,
          rejectionReason: input.reason,
          createdAt: input.decidedAt,
        },
      });
      const verification = await database.transactionVerification.update({
        where: { id: input.context.verification.id },
        data: {
          status: VerificationStatus.REJECTED, decidedBy: input.administratorId, decidedAt: input.decidedAt,
          reviewReason: null, rejectionReason: input.reason, version: input.context.verification.version + 1,
        },
      });
      // Cada pago vuelve al estado que dice su propio vencimiento.
      const byStatus = new Map<string, string[]>();
      for (const payment of input.context.payments) {
        const status = paymentStatusAfterRejection({ accountType: payment.transaction.accountTypeSnapshot, dueDate: payment.dueDate }, input.decidedAt);
        byStatus.set(status, [...(byStatus.get(status) ?? []), payment.id]);
      }
      for (const [status, ids] of byStatus) {
        await database.payment.updateMany({
          where: { id: { in: ids } },
          data: { status, version: { increment: 1 } },
        });
      }
      await database.paymentReceipt.update({
        where: { id: input.context.receipt.id },
        data: { status: "REJECTED", version: { increment: 1 } },
      });
      // The recharge is deliberately not authorized. It remains auditable and
      // can continue only through the receipt-regularization flow.
      await appendBusinessEvents(database, {
        type: "payment.rejected", ...coveredClients(input.context), verificationId: verification.id,
        paymentCount: input.context.payments.length, reason: input.reason, actorUserId: input.administratorId,
      });
      return toVerificationView(verification);
    });
  }

  async loadPaymentsForReceipt(paymentIds: readonly string[]) {
    const payments = await this.prisma.payment.findMany({
      where: { id: { in: [...paymentIds] } },
      select: { id: true, status: true, version: true, transaction: { select: { clientId: true, accountTypeSnapshot: true, client: { select: { groupId: true } } } } },
    });
    return payments.map((payment) => ({
      id: payment.id,
      clientId: payment.transaction.clientId,
      groupId: payment.transaction.client.groupId,
      accountType: payment.transaction.accountTypeSnapshot as AccountType,
      status: payment.status,
      version: payment.version,
    }));
  }

  async saveUploadedReceipt(input: Parameters<PaymentReceiptPersistencePort["saveUploadedReceipt"]>[0]) {
    try {
      return await this.saveUploadedReceiptOnce(input);
    } catch (error) {
      if (isPaymentCodeCollision(error)) throw paymentCodeTaken();
      throw error;
    }
  }

  private async saveUploadedReceiptOnce(input: Parameters<PaymentReceiptPersistencePort["saveUploadedReceipt"]>[0]) {
    return this.prisma.$transaction(async (database) => {
      // Reclama todos los pagos con su versión: si otro comprobante se llevó
      // alguno entre la lectura y aquí, no se guarda nada.
      const claimed = await database.payment.updateMany({
        where: {
          OR: input.payments.map((payment) => ({ id: payment.id, version: payment.expectedVersion })),
          status: { notIn: ["PAID", "UNDER_REVIEW"] },
          transaction: { clientId: { in: [...input.clientIds] } },
        },
        data: { status: "UNDER_REVIEW", version: { increment: 1 } },
      });
      if (claimed.count !== input.payments.length) throw conflict("PAYMENT_DOES_NOT_ACCEPT_RECEIPT", "El pago ya no admite comprobantes");
      const amounts = await database.payment.findMany({
        where: { id: { in: input.payments.map((payment) => payment.id) } },
        select: { id: true, expectedAmount: true },
      });
      const amountById = new Map(amounts.map((payment) => [payment.id, payment.expectedAmount]));
      // Cada asignación cubre su pago completo, en el orden que eligió el cliente.
      const receipt = await database.paymentReceipt.create({ data: {
        ...input.receipt,
        clientId: input.clientId,
        groupId: input.groupId,
        status: "LOADED",
      } });
      const createdAt = new Date();
      await database.paymentReceiptAllocation.createMany({
        data: input.payments.map((payment, index) => ({
          receiptId: receipt.id,
          paymentId: payment.id,
          amount: amountById.get(payment.id)!,
          createdAt: new Date(createdAt.getTime() + index),
        })),
      });
      return toReceiptSnapshot(receipt);
    });
  }

  private async findExistingVerification(receiptId: string) {
    const record = await this.prisma.transactionVerification.findUnique({ where: { receiptId } });
    return record ? toVerificationView(record) : null;
  }

  private async decide(
    context: VerificationDecisionContext,
    decision: (database: Prisma.TransactionClient) => Promise<TransactionVerificationView>,
  ): Promise<TransactionVerificationView> {
    try {
      return await this.prisma.$transaction(async (database) => {
        const verification = await database.transactionVerification.updateMany({
          where: {
            id: context.verification.id,
            version: context.verification.version,
            status: { in: [VerificationStatus.UNDER_REVIEW, VerificationStatus.AUTOMATICALLY_VERIFIED] },
          },
          // This compare-and-swap is the write lock. It prevents two admin
          // decisions loaded from the same version from both becoming valid.
          data: { version: { increment: 1 } },
        });
        const payments = await database.payment.count({
          where: { OR: context.payments.map((payment) => ({ id: payment.id, version: payment.version })), status: "UNDER_REVIEW" },
        });
        const transactions = await database.rechargeTransaction.count({
          where: {
            OR: context.payments.map((payment) => ({
              id: payment.transaction.id,
              version: payment.transaction.version,
              ...(payment.transaction.accountTypeSnapshot === AccountType.PREPAID
                ? { rechargeStatus: "UNDER_REVIEW" }
                : { rechargeStatus: { in: ["APPROVED", "PROCESSING", "COMPLETED"] } }),
            })),
          },
        });
        const receipt = await database.paymentReceipt.count({
          where: { id: context.receipt.id, version: context.receipt.version, status: { in: ["PROCESSED", "FAILED"] } },
        });
        const expected = context.payments.length;
        if (verification.count !== 1 || payments !== expected || transactions !== expected || receipt !== 1) {
          throw conflict("VERIFICATION_ALREADY_RESOLVED", "La verificacion ya fue resuelta o cambio concurrentemente");
        }
        return decision(database);
      });
    } catch (error) {
      if (error instanceof ApplicationError) throw error;
      if (isUniqueError(error)) {
        throw conflict("PAYMENT_EVIDENCE_ALREADY_CONFIRMED", "El comprobante, pago o codigo bancario ya fue confirmado");
      }
      if (isTransactionConflict(error)) {
        throw conflict("VERIFICATION_ALREADY_RESOLVED", "La verificacion ya fue resuelta o cambio concurrentemente");
      }
      throw error;
    }
  }
}

async function claimReceipt(
  database: Prisma.TransactionClient,
  receipt: TransactionReceiptSnapshot,
  status: "PROCESSED" | "FAILED",
) {
  const claimed = await database.paymentReceipt.updateMany({
    where: { id: receipt.id, version: receipt.version, status: { in: ["LOADED", "PROCESSING"] } },
    data: { status, version: { increment: 1 } },
  });
  if (claimed.count !== 1) throw conflict("RECEIPT_ALREADY_PROCESSED", "El comprobante ya fue procesado o cambio concurrentemente");
}

async function assertProcessingContext(database: Prisma.TransactionClient, context: ReceiptProcessingContext) {
  const [payments, transactions] = await Promise.all([
    database.payment.count({
      where: {
        OR: context.payments.map((payment) => ({
          id: payment.id,
          transactionId: payment.transaction.id,
          version: payment.version,
          status: payment.status,
        })),
      },
    }),
    database.rechargeTransaction.count({
      where: {
        OR: context.payments.map((payment) => ({
          id: payment.transaction.id,
          version: payment.transaction.version,
          rechargeStatus: payment.transaction.status,
        })),
      },
    }),
  ]);
  if (payments !== context.payments.length || transactions !== context.payments.length) {
    throw conflict("RECEIPT_PROCESSING_CONFLICT", "El pago o la transaccion cambio mientras se procesaba el comprobante");
  }
}

function toReceiptSnapshot(record: {
  id: string; clientId: string; code: string; originalName: string; mimeType: string; size: number;
  url: string; checksum: string; status: string; version: number;
}): TransactionReceiptSnapshot {
  return {
    id: record.id, clientId: record.clientId, code: record.code, originalName: record.originalName, mimeType: record.mimeType, size: record.size,
    url: record.url, checksum: record.checksum, status: record.status as TransactionReceiptSnapshot["status"], version: record.version,
  };
}

function toCoveredPayment(payment: {
  id: string; status: string; expectedAmount: Prisma.Decimal; dueDate: Date | null; version: number;
  transaction: { id: string; code: string; clientId: string; accountId: string; accountTypeSnapshot: string; rechargeStatus: string; version: number };
}): CoveredPayment {
  return {
    id: payment.id,
    status: payment.status as TransactionPaymentStatus,
    expectedAmount: decimalToNumber(payment.expectedAmount),
    dueDate: payment.dueDate,
    version: payment.version,
    transaction: {
      id: payment.transaction.id,
      code: payment.transaction.code,
      clientId: payment.transaction.clientId,
      accountId: payment.transaction.accountId,
      accountTypeSnapshot: payment.transaction.accountTypeSnapshot as AccountType,
      status: payment.transaction.rechargeStatus as TransactionRechargeStatus,
      version: payment.transaction.version,
    },
  };
}

/* De quién es el hecho de una transferencia: su dueña y, si cubre varias
   sucursales de una empresa, todas ellas. */
function coveredClients(context: Readonly<{ receipt: Readonly<{ clientId: string }>; payments: readonly CoveredPayment[] }>) {
  const clientIds = [...new Set(context.payments.map((payment) => payment.transaction.clientId))];
  return clientIds.length > 1 ? { clientId: context.receipt.clientId, clientIds } : { clientId: context.receipt.clientId };
}

/* Lo que suman los pagos de la transferencia, sumado en centavos. */
function coveredTotal(payments: readonly CoveredPayment[]): Prisma.Decimal {
  const cents = payments.reduce((sum, payment) => sum + MonetaryAmount.fromMajorUnits(payment.expectedAmount).cents, 0n);
  return new Prisma.Decimal(cents.toString()).dividedBy(100);
}

/* Centavos de crédito a devolver por cuenta, solo de los pagos pospago. */
function postpaidCentsByAccount(payments: readonly CoveredPayment[]): Map<string, number> {
  const byAccount = new Map<string, number>();
  for (const payment of payments) {
    if (payment.transaction.accountTypeSnapshot !== AccountType.POSTPAID) continue;
    const cents = Number(MonetaryAmount.fromMajorUnits(payment.expectedAmount).cents);
    byAccount.set(payment.transaction.accountId, (byAccount.get(payment.transaction.accountId) ?? 0) + cents);
  }
  return byAccount;
}

function toVerificationView(record: {
  id: string; receiptId: string; ocrResultId: string | null;
  status: string; expectedAmount: Prisma.Decimal; detectedAmount: Prisma.Decimal | null; amountMatches: boolean | null;
  issues: string; requiresManualReview: boolean; decidedBy: string | null; decidedAt: Date | null;
  reviewReason: string | null; rejectionReason: string | null; version: number;
}): TransactionVerificationView {
  let issues: readonly TransactionVerificationIssue[] = [];
  try { issues = JSON.parse(record.issues) as TransactionVerificationIssue[]; } catch { issues = []; }
  return {
    id: record.id,
    receiptId: record.receiptId, ocrResultId: record.ocrResultId,
    status: record.status as TransactionVerificationStatus,
    expectedAmount: decimalToNumber(record.expectedAmount),
    detectedAmount: record.detectedAmount === null ? null : decimalToNumber(record.detectedAmount),
    amountMatches: record.amountMatches, issues, requiresManualReview: record.requiresManualReview,
    decidedBy: record.decidedBy, decidedAt: record.decidedAt?.toISOString() ?? null,
    reviewReason: record.reviewReason, rejectionReason: record.rejectionReason, version: record.version,
  };
}

function toExtractedData(record: {
  bank: string | null; detectedAmount: Prisma.Decimal | null; detectedDate: Date | null;
  detectedTransactionCode: string | null; originator: string | null; confidence: Prisma.Decimal | null; rawText: string | null;
}): ExtractedTransactionReceiptData {
  return {
    bank: record.bank,
    detectedAmount: record.detectedAmount === null ? null : decimalToNumber(record.detectedAmount),
    detectedDate: record.detectedDate,
    transactionCode: record.detectedTransactionCode,
    originator: record.originator,
    confidence: record.confidence === null ? null : decimalToNumber(record.confidence),
    rawText: record.rawText,
  };
}

function toOcrCreate(
  id: string,
  receiptId: string,
  extracted: ExtractedTransactionReceiptData,
  failureReason: string | null,
) {
  return {
    id, receiptId, bank: extracted.bank, detectedAmount: decimalOrNull(extracted.detectedAmount),
    detectedDate: extracted.detectedDate, detectedTransactionCode: extracted.transactionCode,
    originator: extracted.originator, confidence: decimalOrNull(extracted.confidence), rawText: extracted.rawText, failureReason,
  };
}

function emptyExtractedData(): ExtractedTransactionReceiptData {
  return { bank: null, detectedAmount: null, detectedDate: null, transactionCode: null, originator: null, confidence: null, rawText: null };
}

async function findConfirmedDuplicatesInTransaction(
  database: Prisma.TransactionClient,
  input: { excludeReceiptId: string; checksum: string; transactionCode: string | null },
): Promise<DuplicatePaymentEvidence> {
  const receipt = await database.confirmedPaymentEvidence.findFirst({
    where: { receiptChecksum: input.checksum, receiptId: { not: input.excludeReceiptId } },
    select: { id: true },
  });
  const normalizedCode = normalizeBankReference(input.transactionCode);
  const code = normalizedCode ? await database.confirmedPaymentEvidence.findFirst({
    where: { bankReferenceNormalized: normalizedCode, receiptId: { not: input.excludeReceiptId } },
    select: { id: true },
  }) : null;
  return { checksumUsed: receipt !== null, transactionCodeUsed: code !== null };
}

function decimalOrNull(value: number | null) { return value === null ? null : new Prisma.Decimal(value); }
function decimalToNumber(value: Prisma.Decimal) { return Number(value.toFixed(2)); }
export function normalizeBankReference(value: string | null): string | null {
  const normalized = value?.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") ?? "";
  return normalized || null;
}
function conflict(code: string, message: string) { return new ApplicationError(code, message, 409); }
function isUniqueError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
function isTransactionConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && ["P2025", "P2028", "P2034"].includes(error.code);
}
