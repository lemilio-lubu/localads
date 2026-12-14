import { OcrAnalysis } from "../../domain/ocr/ocr-analysis";
import { TransactionPaymentStatus, TransactionRechargeStatus } from "../../domain/model/domain-status";
import { AccountType, VerificationIssue, VerificationStatus } from "../../domain/recharge.types";

export type TransactionReceiptStatus = "LOADED" | "PROCESSING" | "PROCESSED" | "FAILED" | "REJECTED";
export type TransactionVerificationStatus = VerificationStatus;
export type TransactionVerificationIssue = VerificationIssue;

export type TransactionReceiptSnapshot = Readonly<{
  id: string;
  /* El cliente dueño de la transferencia. */
  clientId: string;
  /* El código del pago («TX-…»): el que ve el cliente y con el que se busca. */
  code: string;
  originalName: string;
  mimeType: string;
  size: number;
  url: string;
  checksum: string;
  status: TransactionReceiptStatus;
  version: number;
}>;

export type ExtractedTransactionReceiptData = Readonly<{
  bank: string | null;
  detectedAmount: number | null;
  detectedDate: Date | null;
  transactionCode: string | null;
  originator: string | null;
  confidence: number | null;
  rawText: string | null;
}>;

export type ReceiptEvaluation = Readonly<{
  status: VerificationStatus.UNDER_REVIEW | VerificationStatus.AUTOMATICALLY_VERIFIED;
  amountMatches: boolean | null;
  issues: readonly TransactionVerificationIssue[];
  requiresManualReview: boolean;
}>;

export type DuplicatePaymentEvidence = Readonly<{
  checksumUsed: boolean;
  transactionCodeUsed: boolean;
}>;

/**
 * Un pago que cubre la transferencia, con su recarga. Pagar una sola recarga es
 * el caso de un único pago; el pago agrupado (solo pospago) trae varios, todos
 * del mismo cliente. El orden es el que eligió el cliente al subirla.
 */
export type CoveredPayment = Readonly<{
  id: string;
  status: TransactionPaymentStatus;
  expectedAmount: number;
  dueDate: Date | null;
  version: number;
  transaction: Readonly<{
    id: string;
    code: string;
    /* La sucursal de la recarga. */
    clientId: string;
    accountId: string;
    accountTypeSnapshot: AccountType;
    status: TransactionRechargeStatus;
    version: number;
  }>;
}>;

export type ReceiptProcessingContext = Readonly<{
  /* Referencia estable del cliente (AND-…): el cliente puede ponerla en la transferencia en vez del código de la recarga. */
  clientReference: string | null;
  payments: readonly CoveredPayment[];
  receipt: TransactionReceiptSnapshot;
  existingVerification: TransactionVerificationView | null;
}>;

export type TransactionVerificationView = Readonly<{
  id: string;
  receiptId: string;
  ocrResultId: string | null;
  status: TransactionVerificationStatus;
  expectedAmount: number;
  detectedAmount: number | null;
  amountMatches: boolean | null;
  issues: readonly TransactionVerificationIssue[];
  requiresManualReview: boolean;
  decidedBy: string | null;
  decidedAt: string | null;
  reviewReason: string | null;
  rejectionReason: string | null;
  version: number;
}>;

export type VerificationDecisionContext = Readonly<{
  payments: readonly CoveredPayment[];
  receipt: TransactionReceiptSnapshot;
  ocr: ExtractedTransactionReceiptData | null;
  verification: TransactionVerificationView;
}>;

export interface TransactionReceiptOcrPort {
  process(receipt: TransactionReceiptSnapshot): Promise<OcrAnalysis>;
}

export interface TransactionVerificationPersistencePort {
  loadReceiptContext(receiptId: string): Promise<ReceiptProcessingContext | null>;
  loadVerificationContext(verificationId: string): Promise<VerificationDecisionContext | null>;
  /* Evidencia ya confirmada por otra transferencia con el mismo archivo o código bancario. */
  findConfirmedDuplicates(input: Readonly<{
    excludeReceiptId: string;
    checksum: string;
    transactionCode: string | null;
  }>): Promise<DuplicatePaymentEvidence>;

  /* Si el cliente tiene otro comprobante, no rechazado, con uno de esos montos y
     la misma fecha. Dos números de banco distintos son dos transferencias. */
  hasSimilarTransfer(input: Readonly<{
    clientId: string;
    excludeReceiptId: string;
    amounts: readonly number[];
    date: Date;
    transactionCode: string | null;
  }>): Promise<boolean>;

  /** Marks the receipt processed and creates both OCR result and verification atomically. */
  saveOcrEvaluation(input: Readonly<{
    context: ReceiptProcessingContext;
    ocrResultId: string;
    verificationId: string;
    extracted: ExtractedTransactionReceiptData;
    evaluation: ReceiptEvaluation;
  }>): Promise<TransactionVerificationView>;

  /** OCR failure is auditable and does not reject or confirm the payment. */
  saveOcrFailure(input: Readonly<{
    context: ReceiptProcessingContext;
    ocrResultId: string;
    verificationId: string;
    failureReason: string;
  }>): Promise<TransactionVerificationView>;

  /**
   * Deshace una lectura que fallo para poder repetirla: borra la verificacion y
   * el resultado vacio y devuelve el comprobante a LOADED. Solo lo hace si el
   * fallo sigue sin resolver (verificacion en revision, comprobante FAILED y
   * ninguna decision firmada); en cualquier otro caso devuelve false y no toca nada.
   */
  discardFailedOcr(receiptId: string): Promise<boolean>;

  /**
   * Comprobantes que nadie llegó a leer: siguen en LOADED, sin verificación,
   * con el pago en revisión y subidos antes de `uploadedBefore`. Ocurre si el
   * backend se reinicia (un despliegue) entre la subida y el OCR, que se lanza
   * fuera de la respuesta. Los más antiguos primero.
   */
  listUnreadReceipts(uploadedBefore: Date, limit: number): Promise<readonly string[]>;

  /** Rechecks expected versions/states and commits the verification and every covered payment (and, in prepaid, its recharge) at once. */
  approveAtomically(input: Readonly<{
    context: VerificationDecisionContext;
    administratorId: string;
    notes: string | null;
    decidedAt: Date;
  }>): Promise<TransactionVerificationView>;

  /** Rechecks expected versions/states and rejects the verification, the receipt and every covered payment at once; each payment returns to the state its own due date says. */
  rejectAtomically(input: Readonly<{
    context: VerificationDecisionContext;
    administratorId: string;
    reason: string;
    decidedAt: Date;
  }>): Promise<TransactionVerificationView>;
}

export type PaymentForReceipt = Readonly<{
  id: string;
  clientId: string;
  groupId: string | null;
  accountType: AccountType;
  status: string;
  version: number;
}>;

export interface PaymentReceiptPersistencePort {
  /* Los pagos que existen entre los pedidos; los que no existen simplemente no vienen. */
  loadPaymentsForReceipt(paymentIds: readonly string[]): Promise<readonly PaymentForReceipt[]>;
  /**
   * Crea la transferencia con una asignación por pago (por su monto completo) y
   * pasa todos los pagos a UNDER_REVIEW en la misma transacción. Si alguno
   * cambió de versión o ya está pagado, no guarda nada.
   */
  saveUploadedReceipt(input: Readonly<{
    clientId: string;
    /* Las sucursales de los pagos (incluye clientId) y, si son varias, su empresa. */
    clientIds: readonly string[];
    groupId: string | null;
    payments: readonly Readonly<{ id: string; expectedVersion: number }>[];
    receipt: Readonly<{
      id: string;
      code: string;
      originalName: string;
      mimeType: string;
      size: number;
      url: string;
      checksum: string;
    }>;
  }>): Promise<TransactionReceiptSnapshot>;
}

export type VerificationRealtimeEvent = Readonly<{
  eventId: string;
  verificationId: string;
  transactionId: string;
  accountId: string;
  status: TransactionVerificationStatus;
  paymentStatus: TransactionPaymentStatus;
  rechargeStatus: TransactionRechargeStatus;
  reason: string | null;
  version: number;
  occurredAt: string;
}>;

export interface VerificationRealtimePublisher {
  publishVerification(event: VerificationRealtimeEvent): void;
}

export const TRANSACTION_VERIFICATION_PERSISTENCE = Symbol("TRANSACTION_VERIFICATION_PERSISTENCE");
export const TRANSACTION_RECEIPT_OCR = Symbol("TRANSACTION_RECEIPT_OCR");
export const PAYMENT_RECEIPT_PERSISTENCE = Symbol("PAYMENT_RECEIPT_PERSISTENCE");
export const VERIFICATION_REALTIME_PUBLISHER = Symbol("VERIFICATION_REALTIME_PUBLISHER");
