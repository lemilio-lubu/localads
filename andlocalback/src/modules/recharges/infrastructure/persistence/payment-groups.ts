import { Prisma } from "../../../../database/prisma-client";
import { TransactionRechargeStatus } from "../../domain/model/domain-status";
import { AWAITING_RECEIPT_STATUSES } from "../../domain/policies/receipt-allocation.policy";

const awaitingReceipt = Prisma.sql`(p."status" IN (${Prisma.join([...AWAITING_RECEIPT_STATUSES])}) AND t."rechargeStatus" <> ${TransactionRechargeStatus.REJECTED})`;
const standsAlone = Prisma.sql`${awaitingReceipt} OR l."receiptId" IS NULL`;

export const paymentGroupKey = Prisma.sql`CASE WHEN ${standsAlone} THEN 'recarga:' || t."id" ELSE l."receiptId" END`;
export const paymentGroupDate = Prisma.sql`CASE WHEN ${standsAlone} THEN t."createdAt" ELSE l."createdAt" END`;

export function paymentGroupRows(filters: readonly Prisma.Sql[]): Prisma.Sql {
  return Prisma.sql`
      SELECT t."id" AS "transactionId", ${paymentGroupKey} AS "key", ${paymentGroupDate} AS "date"
      FROM "RechargeTransaction" t
      JOIN "Payment" p ON p."transactionId" = t."id"
      LEFT JOIN LATERAL (
        SELECT a."receiptId", r."createdAt" FROM "PaymentReceiptAllocation" a JOIN "PaymentReceipt" r ON r."id" = a."receiptId"
        WHERE a."paymentId" = p."id" ORDER BY a."createdAt" DESC, a."id" DESC LIMIT 1
      ) l ON TRUE
      WHERE ${Prisma.join([...filters], " AND ")}`;
}
