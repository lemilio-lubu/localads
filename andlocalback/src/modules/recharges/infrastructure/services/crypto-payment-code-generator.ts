import { randomUUID } from "node:crypto";
import { PaymentCodeGenerator } from "../../application/ports/recharge.ports";
import { paymentCode } from "../../domain/value-objects/codes";

/* Un UUID v4 al azar; el índice único de PaymentReceipt.code descarta el
   choque, que en la práctica no ocurre. */
export class CryptoPaymentCodeGenerator implements PaymentCodeGenerator {
  next(): string {
    return paymentCode(randomUUID());
  }
}
