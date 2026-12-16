import { randomUUID } from "node:crypto";
import { PaymentCodeGenerator } from "../../src/modules/recharges/application/ports/recharge.ports";
import { paymentCode } from "../../src/modules/recharges/domain/value-objects/codes";

export function testPaymentCode(): string {
  return paymentCode(randomUUID());
}

export function paymentCodes(...codes: string[]): PaymentCodeGenerator {
  const queue = [...codes];
  return { next: () => queue.shift() ?? testPaymentCode() };
}
