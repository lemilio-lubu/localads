import { DomainError } from "../core/domain-error";
import { TransactionPaymentStatus } from "../model/domain-status";
import { AccountType } from "../recharge.types";
import { MonetaryAmount } from "../value-objects/monetary-amount";

/* Un pago que una transferencia quiere cubrir, visto con lo que la regla necesita. */
export type AllocatablePayment = Readonly<{
  id: string;
  clientId: string;
  /* La empresa de su sucursal (null: cliente suelto). */
  groupId: string | null;
  accountType: AccountType;
  status: string;
}>;

/* Los estados en que un pago espera una transferencia: nunca tuvo una, o la
   que tuvo se rechazó. La lista del cliente los pone en «por pagar». */
export const AWAITING_RECEIPT_STATUSES: readonly TransactionPaymentStatus[] = [
  TransactionPaymentStatus.PENDING,
  TransactionPaymentStatus.IN_CREDIT,
  TransactionPaymentStatus.REJECTED,
  TransactionPaymentStatus.OVERDUE,
];
const ACCEPTS_RECEIPT = new Set<string>(AWAITING_RECEIPT_STATUSES);

/**
 * Qué pagos puede cubrir una misma transferencia. Es el único sitio donde vive
 * la regla del pago agrupado: pagar una sola recarga es el caso N = 1 del mismo
 * flujo, y solo pospago admite N > 1 (en prepago cada recarga espera su propio
 * pago antes de ejecutarse).
 *
 * Multicuenta: los pagos pueden ser de varias sucursales si todas son de la
 * misma empresa. Que quien sube la transferencia entre a todas lo comprueba
 * el caso de uso con sus membresías.
 */
export class ReceiptAllocationPolicy {
  assertCanCover(payments: readonly AllocatablePayment[]): void {
    if (payments.length === 0) throw new DomainError("PAYMENT_REQUIRED", "Elige al menos un pago");
    if (new Set(payments.map((payment) => payment.id)).size !== payments.length) {
      throw new DomainError("PAYMENT_REPEATED", "Un pago aparece más de una vez");
    }
    if (new Set(payments.map((payment) => payment.clientId)).size !== 1) {
      const groups = new Set(payments.map((payment) => payment.groupId));
      if (groups.size !== 1 || groups.has(null)) {
        throw new DomainError("PAYMENTS_FROM_DIFFERENT_CLIENTS", "Los pagos deben ser del mismo cliente o de sucursales de la misma empresa");
      }
    }
    if (payments.length > 1 && payments.some((payment) => payment.accountType !== AccountType.POSTPAID)) {
      throw new DomainError("GROUPED_PAYMENT_POSTPAID_ONLY", "Solo los pagos pospago se pueden pagar juntos");
    }
    const closed = payments.find((payment) => !ACCEPTS_RECEIPT.has(payment.status));
    if (closed) {
      throw closed.status === TransactionPaymentStatus.PAID
        ? new DomainError("PAYMENT_ALREADY_CONFIRMED", "Uno de los pagos ya está pagado")
        : new DomainError("PAYMENT_DOES_NOT_ACCEPT_RECEIPT", "Uno de los pagos no admite otro comprobante");
    }
  }

  /* La empresa que paga, si la transferencia cubre varias sucursales; null si
     todos los pagos son de un solo cliente. Se llama después de assertCanCover. */
  payingGroup(payments: readonly AllocatablePayment[]): string | null {
    return new Set(payments.map((payment) => payment.clientId)).size > 1 ? payments[0]!.groupId : null;
  }

  /* Lo que la transferencia debería traer: cada asignación cubre su pago completo. */
  total(amounts: readonly number[]): MonetaryAmount {
    return amounts.reduce((sum, amount) => sum.add(MonetaryAmount.fromMajorUnits(amount)), MonetaryAmount.zero());
  }

  /**
   * Al aprobar una transferencia agrupada a la que le falta dinero, quien
   * aprueba debe dejar el motivo. Sin monto detectado no hay diferencia que
   * explicar (la lectura pudo fallar); con sobrante basta el aviso.
   * Con N = 1 no se exige: es el flujo de siempre y la diferencia ya la ve
   * quien aprueba. La pantalla de revisión aplica la misma regla.
   */
  requiresShortfallNote(input: Readonly<{ paymentCount: number; total: MonetaryAmount; detected: number | null }>): boolean {
    if (input.paymentCount < 2 || input.detected === null) return false;
    return MonetaryAmount.fromMajorUnits(input.detected).cents < input.total.cents;
  }
}

/* A qué estado vuelve un pago cuando se rechaza su transferencia: en pospago,
   según su propio vencimiento; en prepago queda rechazado. */
export function paymentStatusAfterRejection(
  payment: Readonly<{ accountType: AccountType; dueDate: Date | null }>,
  decidedAt: Date,
): TransactionPaymentStatus {
  if (payment.accountType !== AccountType.POSTPAID) return TransactionPaymentStatus.REJECTED;
  return payment.dueDate && payment.dueDate.getTime() < decidedAt.getTime()
    ? TransactionPaymentStatus.OVERDUE
    : TransactionPaymentStatus.IN_CREDIT;
}
