import { randomUUID } from "node:crypto";
import { PaymentCodeGenerator } from "../../application/ports/recharge.ports";
import { paymentCode } from "../../domain/value-objects/codes";

export class CryptoPaymentCodeGenerator implements PaymentCodeGenerator {
  next(): string {
    return paymentCode(randomUUID());
  }
}
