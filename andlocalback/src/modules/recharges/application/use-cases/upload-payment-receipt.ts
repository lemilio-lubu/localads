import { ApplicationError } from "../../../../common/errors/application.error";
import { DomainError } from "../../domain/core/domain-error";
import { withFreshPaymentCode } from "../with-fresh-payment-code";
import { ReceiptAllocationPolicy } from "../../domain/policies/receipt-allocation.policy";
import { ReceiptUpload } from "../../domain/recharge.types";
import { PaymentCodeGenerator, ReceiptProcessor } from "../ports/recharge.ports";
import {
  PaymentReceiptPersistencePort,
  TransactionReceiptSnapshot,
} from "../ports/transaction-verification.ports";

export type UploadPaymentReceiptCommand = Readonly<{
  /* Uno o varios pagos; varios solo en pospago (ReceiptAllocationPolicy). */
  paymentIds: readonly string[];
  /* Las sucursales de quien sube el comprobante: todos los pagos tienen que
     ser de alguna. Sin valor solo en las pruebas sin sesión. */
  clientIds?: readonly string[];
  file: ReceiptUpload;
}>;

/** Stores evidence only. OCR is dispatched explicitly after this use case succeeds. */
export class UploadPaymentReceipt {
  constructor(
    private readonly persistence: PaymentReceiptPersistencePort,
    private readonly receiptProcessor: ReceiptProcessor,
    private readonly paymentCodes: PaymentCodeGenerator,
    private readonly policy = new ReceiptAllocationPolicy(),
  ) {}

  async execute(command: UploadPaymentReceiptCommand): Promise<TransactionReceiptSnapshot> {
    const paymentIds = (command.paymentIds ?? []).map((id) => (typeof id === "string" ? id.trim() : ""));
    if (paymentIds.length === 0 || paymentIds.some((id) => id.length === 0)) {
      throw new ApplicationError("PAYMENT_REQUIRED", "El pago es obligatorio");
    }
    if (command.clientIds !== undefined && command.clientIds.length === 0) {
      throw new ApplicationError("CLIENT_REQUIRED", "El cliente no puede estar vacio");
    }
    const payments = await this.persistence.loadPaymentsForReceipt([...new Set(paymentIds)]);
    if (payments.length !== new Set(paymentIds).size) throw new ApplicationError("PAYMENT_NOT_FOUND", "El pago no existe", 404);
    const owned = command.clientIds && new Set(command.clientIds);
    if (owned && payments.some((payment) => !owned.has(payment.clientId))) {
      throw new ApplicationError("PAYMENT_NOT_OWNED", "El pago no pertenece al cliente", 409);
    }
    const byId = new Map(payments.map((payment) => [payment.id, payment]));
    const ordered = paymentIds.map((id) => byId.get(id)!);
    try {
      this.policy.assertCanCover(ordered);
    } catch (error) {
      if (error instanceof DomainError) throw new ApplicationError(error.code, error.message, 409);
      throw error;
    }

    const stored = await this.receiptProcessor.process(command.file);
    return withFreshPaymentCode(this.paymentCodes, (code) => this.persistence.saveUploadedReceipt({
      /* Dueña: la sucursal de la primera recarga, la de la referencia de pago
         que el cliente vio al pagar. */
      clientId: ordered[0]!.clientId,
      clientIds: [...new Set(ordered.map((payment) => payment.clientId))],
      groupId: this.policy.payingGroup(ordered),
      payments: ordered.map((payment) => ({ id: payment.id, expectedVersion: payment.version })),
      receipt: {
        id: stored.id,
        code,
        originalName: stored.originalName,
        mimeType: stored.mimeType,
        size: stored.size,
        url: stored.url,
        checksum: stored.checksum,
      },
    }));
  }

  private assertRequired(value: string, code: string, message: string): void {
    if (typeof value !== "string" || value.trim().length === 0) throw new ApplicationError(code, message);
  }
}
