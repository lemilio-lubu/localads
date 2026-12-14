import { randomUUID } from "node:crypto";
import { PaymentCodeGenerator } from "../../src/modules/recharges/application/ports/recharge.ports";
import { paymentCode } from "../../src/modules/recharges/domain/value-objects/codes";

/** Un código de pago válido y al azar, para crear transferencias en las pruebas. */
export function testPaymentCode(): string {
  return paymentCode(randomUUID());
}

/** Generador que entrega los códigos dados en orden y, al acabarse, códigos al azar. */
export function paymentCodes(...codes: string[]): PaymentCodeGenerator {
  const queue = [...codes];
  return { next: () => queue.shift() ?? testPaymentCode() };
}
