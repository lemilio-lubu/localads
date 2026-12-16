import { Injectable } from "@nestjs/common";
import { Prisma } from "../../../../database/prisma-client";
import { PrismaService } from "../../../../database/prisma.service";
import { receiptOwnershipWhere } from "../../../../common/access/manager-scope";
import { PaymentDocumentLine, PaymentDocumentsPort, PaymentDocumentsScope, PaymentDocumentsSource } from "../../application/ports/payment-documents.ports";
import { InvoiceStatus } from "../../domain/model/domain-status";
import { AdvertisingPlatform, VerificationStatus } from "../../domain/recharge.types";
import { billingHolderSelect, billingSnapshotSelect, currentBillingRecipient, frozenBillingRecipient } from "./billing-snapshot";
import { paymentGroupRows } from "./payment-groups";

const lineSelect = {
  id: true,
  code: true,
  createdAt: true,
  totalAmount: true,
  ...billingSnapshotSelect,
  client: { select: billingHolderSelect },
  details: { select: { platformSnapshot: true }, orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] },
  invoice: { select: { id: true, invoiceNumber: true, fiscalNumber: true, documentUrl: true, status: true } },
} satisfies Prisma.RechargeTransactionSelect;

type LineRecord = Prisma.RechargeTransactionGetPayload<{ select: typeof lineSelect }>;

@Injectable()
export class PrismaPaymentDocumentsRepository implements PaymentDocumentsPort {
  constructor(private readonly prisma: PrismaService) {}

  async loadPaymentDocuments(receiptId: string, scope: PaymentDocumentsScope): Promise<PaymentDocumentsSource | null> {
    if (scope.clientIds && !scope.clientIds.length) return null;
    if (scope.managerId && !(await this.managesWholeReceipt(receiptId, scope.managerId))) return null;
    const [rows, everyRow] = await Promise.all([this.coveredTransactions(receiptId, scopeFilters(scope)), this.coveredTransactions(receiptId, [])]);
    if (!rows.length) return null;
    const transactionIds = rows.map((row) => row.transactionId);
    const [receipt, records, allocated] = await Promise.all([
      this.prisma.paymentReceipt.findUniqueOrThrow({
        where: { id: receiptId },
        select: { id: true, code: true, createdAt: true, verification: { select: { status: true } }, client: { select: billingHolderSelect } },
      }),
      this.prisma.rechargeTransaction.findMany({ where: { id: { in: transactionIds } }, select: lineSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
      this.prisma.paymentReceiptAllocation.aggregate({ where: { receiptId, payment: { transactionId: { in: transactionIds } } }, _sum: { amount: true } }),
    ]);
    const holder = currentBillingRecipient(receipt.client);
    return {
      receipt: {
        id: receipt.id,
        code: receipt.code,
        createdAt: receipt.createdAt,
        amount: Number(allocated._sum.amount ?? 0),
        partial: rows.length < everyRow.length,
        verificationStatus: (receipt.verification?.status as VerificationStatus | undefined) ?? null,
      },
      holder: { name: holder.name, idNumber: holder.idNumber },
      lines: records.map(toLine),
    };
  }

  private coveredTransactions(receiptId: string, scope: readonly Prisma.Sql[]) {
    const filters = [Prisma.sql`EXISTS (SELECT 1 FROM "PaymentReceiptAllocation" x WHERE x."paymentId" = p."id" AND x."receiptId" = ${receiptId})`, ...scope];
    return this.prisma.$queryRaw<{ transactionId: string }[]>`
      SELECT g."transactionId" FROM (${paymentGroupRows(filters)}) g WHERE g."key" = ${receiptId}`;
  }

  private async managesWholeReceipt(receiptId: string, managerId: string): Promise<boolean> {
    const where = { id: receiptId, ...receiptOwnershipWhere({ managerId }) } as Prisma.PaymentReceiptWhereInput;
    return (await this.prisma.paymentReceipt.count({ where })) > 0;
  }
}

function scopeFilters(scope: PaymentDocumentsScope): Prisma.Sql[] {
  return scope.clientIds ? [Prisma.sql`t."clientId" IN (${Prisma.join([...scope.clientIds])})`] : [];
}

function toLine(record: LineRecord): PaymentDocumentLine {
  const billedTo = frozenBillingRecipient(record) ?? currentBillingRecipient(record.client);
  return {
    transactionId: record.id,
    transactionCode: record.code,
    createdAt: record.createdAt,
    platforms: [...new Set(record.details.map((detail) => detail.platformSnapshot as AdvertisingPlatform))],
    branch: record.client.name,
    billedTo: { name: billedTo.name, idNumber: billedTo.idNumber },
    totalAmount: Number(record.totalAmount),
    invoice: record.invoice
      ? {
        id: record.invoice.id,
        invoiceNumber: record.invoice.invoiceNumber,
        fiscalNumber: record.invoice.fiscalNumber,
        issued: record.invoice.documentUrl !== null,
        manual: record.invoice.status === InvoiceStatus.MANUAL,
      }
      : null,
  };
}
