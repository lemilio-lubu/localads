import { ApplicationError } from "../../../../common/errors/application.error";
import { Prisma } from "../../../../database/prisma-client";
import { PAYMENT_CODE_TAKEN } from "../../application/with-fresh-payment-code";

export function isPaymentCodeCollision(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  if (JSON.stringify(error.meta ?? {}).includes("PaymentReceipt_code_key")) return true;
  const target = error.meta?.target;
  return error.meta?.modelName === "PaymentReceipt" && Array.isArray(target) && target.length === 1 && target[0] === "code";
}

export function paymentCodeTaken(): ApplicationError {
  return new ApplicationError(PAYMENT_CODE_TAKEN, "El código del pago ya existe; vuelve a intentarlo", 409);
}
