import { ApplicationError } from "../../../common/errors/application.error";
import { PaymentCodeGenerator } from "./ports/recharge.ports";

export const PAYMENT_CODE_TAKEN = "PAYMENT_CODE_TAKEN";
const attempts = 3;

export async function withFreshPaymentCode<T>(codes: PaymentCodeGenerator, save: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await save(codes.next());
    } catch (error) {
      if (!(error instanceof ApplicationError) || error.code !== PAYMENT_CODE_TAKEN || attempt >= attempts) throw error;
    }
  }
}
