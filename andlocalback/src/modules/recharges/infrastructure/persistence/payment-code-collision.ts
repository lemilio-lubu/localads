import { ApplicationError } from "../../../../common/errors/application.error";
import { Prisma } from "../../../../database/prisma-client";
import { PAYMENT_CODE_TAKEN } from "../../application/with-fresh-payment-code";

/* El P2002 del índice único de PaymentReceipt.code. Con el adaptador de
   PostgreSQL, Prisma trae el nombre del índice en driverAdapterError; sin él,
   el campo en target. Así no se confunde con el choque de idempotencia. */
export function isPaymentCodeCollision(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  if (JSON.stringify(error.meta ?? {}).includes("PaymentReceipt_code_key")) return true;
  const target = error.meta?.target;
  return error.meta?.modelName === "PaymentReceipt" && Array.isArray(target) && target.length === 1 && target[0] === "code";
}

export function paymentCodeTaken(): ApplicationError {
  return new ApplicationError(PAYMENT_CODE_TAKEN, "El código del pago ya existe; vuelve a intentarlo", 409);
}
