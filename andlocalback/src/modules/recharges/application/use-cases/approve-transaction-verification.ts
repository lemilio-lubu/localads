import { ApplicationError } from "../../../../common/errors/application.error";
import { ReceiptAllocationPolicy } from "../../domain/policies/receipt-allocation.policy";
import { TransactionPaymentStatus, TransactionRechargeStatus } from "../../domain/model/domain-status";
import { AccountType, VerificationStatus } from "../../domain/recharge.types";
import {
  TransactionVerificationPersistencePort,
  VerificationRealtimePublisher,
  TransactionVerificationView,
} from "../ports/transaction-verification.ports";

export type ApproveTransactionVerificationCommand = Readonly<{
  verificationId: string;
  administratorId: string;
  notes?: string;
}>;

/* Aprobar declara recibida la transferencia: todos los pagos que cubre quedan
   pagados a la vez, o ninguno. */
export class ApproveTransactionVerification {
  constructor(
    private readonly persistence: TransactionVerificationPersistencePort,
    private readonly now: () => Date = () => new Date(),
    private readonly realtime: VerificationRealtimePublisher = { publishVerification: () => undefined },
    private readonly allocation = new ReceiptAllocationPolicy(),
  ) {}

  async execute(command: ApproveTransactionVerificationCommand): Promise<TransactionVerificationView> {
    this.assertRequired(command.verificationId, "VERIFICATION_REQUIRED", "La verificacion es obligatoria");
    this.assertRequired(command.administratorId, "ADMINISTRATOR_REQUIRED", "El administrador es obligatorio");
    const context = await this.persistence.loadVerificationContext(command.verificationId);
    if (!context) throw new ApplicationError("VERIFICATION_NOT_FOUND", "La verificacion no existe", 404);

    if (context.verification.status !== VerificationStatus.UNDER_REVIEW &&
        context.verification.status !== VerificationStatus.AUTOMATICALLY_VERIFIED) {
      throw new ApplicationError("VERIFICATION_ALREADY_RESOLVED", "La verificacion ya fue resuelta", 409);
    }
    if (context.payments.some((payment) => payment.status !== TransactionPaymentStatus.UNDER_REVIEW)) {
      throw new ApplicationError("PAYMENT_NOT_UNDER_REVIEW", "El pago debe estar en revision", 409);
    }
    if (context.payments.some((payment) => payment.transaction.accountTypeSnapshot === AccountType.PREPAID &&
        payment.transaction.status !== TransactionRechargeStatus.UNDER_REVIEW)) {
      throw new ApplicationError("TRANSACTION_NOT_UNDER_REVIEW", "La recarga debe estar en revision", 409);
    }
    const notes = command.notes?.trim() || null;
    const total = this.allocation.total(context.payments.map((payment) => payment.expectedAmount));
    if (!notes && this.allocation.requiresShortfallNote({
      paymentCount: context.payments.length,
      total,
      detected: context.verification.detectedAmount,
    })) {
      throw new ApplicationError("SHORTFALL_NOTE_REQUIRED", "La transferencia trae menos de lo que suman los pagos: explica por qué la apruebas", 400);
    }
    const duplicates = await this.persistence.findConfirmedDuplicates({
      excludeReceiptId: context.receipt.id,
      checksum: context.receipt.checksum,
      transactionCode: context.ocr?.transactionCode ?? null,
    });
    if (duplicates.checksumUsed) {
      throw new ApplicationError("RECEIPT_ALREADY_CONFIRMED", "El comprobante ya confirmo otro pago", 409);
    }
    if (duplicates.transactionCodeUsed) {
      throw new ApplicationError("BANK_REFERENCE_ALREADY_CONFIRMED", "El codigo bancario ya confirmo otro pago", 409);
    }

    const decidedAt = this.now();
    const result = await this.persistence.approveAtomically({
      context,
      administratorId: command.administratorId.trim(),
      notes,
      decidedAt,
    });
    /* Una señal por recarga: cada pantalla del cliente sigue su propia recarga. */
    for (const payment of context.payments) {
      this.realtime.publishVerification({
        eventId: `${result.id}:${result.version}:${payment.id}`,
        verificationId: result.id,
        transactionId: payment.transaction.id,
        accountId: payment.transaction.accountId,
        status: result.status,
        paymentStatus: TransactionPaymentStatus.PAID,
        rechargeStatus: payment.transaction.accountTypeSnapshot === AccountType.PREPAID
          ? TransactionRechargeStatus.APPROVED
          : payment.transaction.status,
        reason: null,
        version: result.version,
        occurredAt: decidedAt.toISOString(),
      });
    }
    return result;
  }

  private assertRequired(value: string, code: string, message: string): void {
    if (typeof value !== "string" || value.trim().length === 0) throw new ApplicationError(code, message);
  }
}
