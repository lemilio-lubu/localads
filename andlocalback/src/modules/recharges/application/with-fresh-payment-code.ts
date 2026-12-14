import { ApplicationError } from "../../../common/errors/application.error";
import { PaymentCodeGenerator } from "./ports/recharge.ports";

/** Lo que lanza la persistencia cuando el código de pago ya existe. */
export const PAYMENT_CODE_TAKEN = "PAYMENT_CODE_TAKEN";
const attempts = 3;

/* Guarda con un código de pago nuevo y, si choca con uno que ya existe (con un UUID
   no pasa en la práctica), lo intenta de nuevo con otro. Un solo sitio para los dos caminos que
   crean transferencias: la recarga prepago y la subida de comprobante. */
export async function withFreshPaymentCode<T>(codes: PaymentCodeGenerator, save: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await save(codes.next());
    } catch (error) {
      if (!(error instanceof ApplicationError) || error.code !== PAYMENT_CODE_TAKEN || attempt >= attempts) throw error;
    }
  }
}
