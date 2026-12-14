import { resolveInternalNames } from "./internal-user-names";
import { clientOwnershipWhere, receiptOwnershipWhere } from "../../../../common/access/manager-scope";
import { Injectable } from "@nestjs/common";
import { Prisma } from "../../../../database/prisma-client";
import { PrismaService } from "../../../../database/prisma.service";
import { containsIgnoringCase, containsPattern, idsMatchingText } from "../../../../database/text-search";
import { AWAITING_RECEIPT_STATUSES } from "../../domain/policies/receipt-allocation.policy";
import {
  AdminTransactionDetailView,
  AdminTransactionFilters,
  AdminTransactionPage,
  ClientPaymentFilters,
  ClientPaymentGroupView,
  ClientTransactionFilters,
  ClientTransactionDetailView,
  InvoiceQueryView,
  PageResult,
  PaymentReceiptClientView,
  VerificationFilters,
  VerificationListItemView,
  Phase7QueryPort,
  PautaQueryView,
  RechargeContextView,
  TransactionDetailQueryView,
  TransactionListItemView,
  TransactionPaymentQueryView,
  VerificationAdminView,
  VerificationPaymentView,
  PayablePaymentView,
} from "../../application/ports/phase7-query.ports";
import {
  InvoiceStatus,
  PautaStatus,
  TransactionDetailStatus,
  TransactionPaymentStatus,
  TransactionRechargeStatus,
} from "../../domain/model/domain-status";
import { AccountType, AdvertisingPlatform, VerificationIssue, VerificationStatus } from "../../domain/recharge.types";
import { AndPricingPolicy } from "../../domain/policies/and-pricing.policy";
import { MonetaryAmount } from "../../domain/value-objects/monetary-amount";
import { decimalToMonetaryAmount } from "./prisma-multi-recharge.repository";

const transactionListSelect = {
  id: true,
  code: true,
  clientId: true,
  client: { select: { name: true } },
  accountId: true,
  accountTypeSnapshot: true,
  rechargeStatus: true,
  pautaAmount: true,
  totalAmount: true,
  createdAt: true,
  details: { select: { platformSnapshot: true, pausedAt: true, status: true }, orderBy: { id: "asc" as const } },
  payment: {
    select: {
      status: true,
      dueDate: true,
      /* Solo la transferencia más reciente: su código es el que ve el cliente. */
      receiptAllocations: { select: { receipt: { select: { code: true } } }, orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }], take: 1 },
    },
  },
} satisfies Prisma.RechargeTransactionSelect;

const clientDetailSelect = {
  id: true,
  code: true,
  clientId: true,
  accountId: true,
  accountTypeSnapshot: true,
  creditDaysSnapshot: true,
  rechargeStatus: true,
  pautaAmount: true,
  isdAmount: true,
  agencyFeeAmount: true,
  vatBaseAmount: true,
  vatAmount: true,
  totalAmount: true,
  isdRateSnapshot: true,
  agencyFeeRateSnapshot: true,
  vatRateSnapshot: true,
  completedAt: true,
  createdAt: true,
  details: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }], include: { pauta: { select: { status: true } } } },
  payment: {
    /* Los comprobantes llegan por la asignación al pago: una transferencia puede cubrir varios. */
    include: {
      receiptAllocations: {
        include: { receipt: { include: { verification: { select: { status: true, reviewReason: true, updatedAt: true } } } } },
        orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
      },
    },
  },
  invoice: true,
} satisfies Prisma.RechargeTransactionSelect;

const adminDetailSelect = {
  ...clientDetailSelect,
  client: { select: { name: true } },
} satisfies Prisma.RechargeTransactionSelect;

/* Los pagos de una transferencia, en el orden que eligió el cliente. */
const coveredPaymentsInclude = {
  allocations: {
    select: { payment: { select: { id: true, expectedAmount: true, dueDate: true, transaction: { select: { id: true, code: true, pautaAmount: true, clientId: true, client: { select: { name: true } } } } } } },
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
  },
} satisfies Prisma.PaymentReceiptSelect;

const verificationAdminInclude = {
  receipt: { include: coveredPaymentsInclude },
  ocrResult: true,
  decisionAudits: { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }] },
} satisfies Prisma.TransactionVerificationInclude;
type VerificationAdminRecord = Prisma.TransactionVerificationGetPayload<{ include: typeof verificationAdminInclude }>;

type TransactionListRecord = Prisma.RechargeTransactionGetPayload<{ select: typeof transactionListSelect }>;
type ClientDetailRecord = Prisma.RechargeTransactionGetPayload<{ select: typeof clientDetailSelect }>;
type AdminDetailRecord = Prisma.RechargeTransactionGetPayload<{ select: typeof adminDetailSelect }>;

@Injectable()
export class PrismaPhase7QueryRepository implements Phase7QueryPort {
  constructor(private readonly prisma: PrismaService) {}

  async getRechargeContext(clientId: string): Promise<RechargeContextView | null> {
    const account = await this.prisma.account.findFirst({
      where: { clientId, status: "ACTIVE" },
      select: { id: true, type: true, creditDays: true, creditLimit: true, creditUsed: true },
      orderBy: { id: "asc" },
    });
    if (!account) return null;

    const limit = decimalToMonetaryAmount(account.creditLimit);
    const used = decimalToMonetaryAmount(account.creditUsed);
    // El disponible nunca es negativo: si lo usado supera al limite por un
    // ajuste manual, se informa cero en vez de una cifra sin sentido.
    const available = limit.cents > used.cents ? limit.subtract(used) : MonetaryAmount.zero();

    return {
      account: {
        id: account.id,
        type: account.type as AccountType,
        creditDays: account.creditDays,
        creditLimit: limit.toSafeNumber(),
        creditUsed: used.toSafeNumber(),
        creditAvailable: available.toSafeNumber(),
      },
      rates: {
        isd: AndPricingPolicy.ISD_RATE_BASIS_POINTS / 10_000,
        agencyFee: AndPricingPolicy.AGENCY_COMMISSION_RATE_BASIS_POINTS / 10_000,
        vat: AndPricingPolicy.VAT_RATE_BASIS_POINTS / 10_000,
      },
      pautas: await this.listPautasByClient(clientId),
    };
  }

  async listPayablePaymentsByClients(clientIds: readonly string[]): Promise<readonly PayablePaymentView[]> {
    const payments = await this.prisma.payment.findMany({
      where: { status: { in: ["IN_CREDIT", "OVERDUE"] }, transaction: { clientId: { in: [...clientIds] }, accountTypeSnapshot: AccountType.POSTPAID } },
      select: { id: true, status: true, expectedAmount: true, dueDate: true, createdAt: true, transaction: { select: { id: true, code: true, clientId: true, client: { select: { name: true } } } } },
      orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
    });
    /* Las vencidas primero: es lo que bloquea pedir más recargas. */
    const rank = (status: string) => (status === "OVERDUE" ? 0 : 1);
    return [...payments].sort((a, b) => rank(a.status) - rank(b.status)).map((payment) => ({
      paymentId: payment.id,
      transactionId: payment.transaction.id,
      transactionCode: payment.transaction.code,
      clientId: payment.transaction.clientId,
      clientName: payment.transaction.client.name,
      status: payment.status as TransactionPaymentStatus,
      expectedAmount: money(payment.expectedAmount),
      dueDate: iso(payment.dueDate),
      createdAt: payment.createdAt.toISOString(),
    }));
  }

  async listPautasByClient(clientId: string): Promise<readonly PautaQueryView[]> {
    const records = await this.prisma.pauta.findMany({
      where: { clientId },
      select: {
        id: true,
        platform: true,
        externalAccountId: true,
        status: true,
        currentBalance: true,
        activatedAt: true,
        transactionDetails: {
          where: { status: TransactionDetailStatus.COMPLETED },
          select: { effectiveRechargeDate: true, completedAt: true },
          orderBy: [{ effectiveRechargeDate: "desc" }, { completedAt: "desc" }, { id: "desc" }],
          take: 1,
        },
      },
      orderBy: [{ platform: "asc" }, { id: "asc" }],
    });
    // En camino: recarga aprobada o en proceso cuyo detalle aún no llegó a la
    // plataforma. Lo pausado espera una decisión del equipo y no se promete.
    const pending = await this.prisma.transactionDetail.groupBy({
      by: ["pautaId"],
      where: {
        pautaId: { in: records.map((record) => record.id) },
        status: { notIn: [TransactionDetailStatus.COMPLETED, TransactionDetailStatus.REJECTED] },
        pausedAt: null,
        transaction: { rechargeStatus: { in: [TransactionRechargeStatus.APPROVED, TransactionRechargeStatus.PROCESSING] } },
      },
      _sum: { requestedAmount: true },
    });
    const pendingByPauta = new Map(pending.map((row) => [row.pautaId, row._sum.requestedAmount]));

    return records.map((record) => ({
      id: record.id,
      platform: record.platform as AdvertisingPlatform,
      externalAccountId: record.externalAccountId,
      status: record.status as PautaStatus,
      currentBalance: money(record.currentBalance),
      pendingAmount: money(pendingByPauta.get(record.id) ?? new Prisma.Decimal(0)),
      activatedAt: iso(record.activatedAt),
      lastRechargeAt: iso(record.transactionDetails[0]?.effectiveRechargeDate ?? record.transactionDetails[0]?.completedAt),
    }));
  }

  /* Por código del pago o de la recarga (sin mayúsculas) o por nombre del
     cliente (sin mayúsculas ni tildes): «perseo» encuentra «PERSEOSOFT S.A.».
     El del pago es el que el cliente le pasa al admin; el de la recarga sigue
     sirviendo para las antiguas («TX-<uuid>») y para el admin. */
  private async transactionSearch(value: string | undefined): Promise<Prisma.RechargeTransactionWhereInput> {
    const term = value?.trim();
    if (!term) return {};
    const clientIds = await idsMatchingText(this.prisma, "Client", ["name"], term);
    return {
      OR: [
        { code: containsIgnoringCase(term) },
        { payment: { is: { receiptAllocations: { some: { receipt: paymentCodeWhere(term) } } } } },
        { clientId: { in: clientIds } },
      ],
    };
  }

  async listTransactionsByClient(
    input: ClientTransactionFilters,
  ): Promise<PageResult<TransactionListItemView>> {
    // Las sucursales las decide la política de acceso: el filtro nunca amplía.
    return this.listTransactionPage({
      ...(await this.transactionSearch(input.search)),
      clientId: { in: [...input.clientIds] },
      rechargeStatus: input.rechargeStatus,
      payment: input.paymentStatus ? { is: { status: input.paymentStatus } } : undefined,
      createdAt: dateRange(input.dateFrom, input.dateTo),
    }, input.page, input.pageSize);
  }

  /* Una sola lista por fecha. Cada recarga que espera transferencia (nunca
     tuvo, o la que tuvo se rechazó) es una fila suelta con la fecha de la
     recarga. El resto se agrupa por su transferencia más reciente, con la fecha
     de la transferencia. La página se calcula en SQL sobre las filas, no sobre
     las recargas, para que una transferencia no quede partida en dos páginas. */
  async listPaymentsByClient(input: ClientPaymentFilters): Promise<PageResult<ClientPaymentGroupView>> {
    const term = input.search?.trim();
    const searchClientIds = term ? await idsMatchingText(this.prisma, "Client", ["name"], term) : [];
    const awaiting = [...AWAITING_RECEIPT_STATUSES];

    const filters: Prisma.Sql[] = [Prisma.sql`t."clientId" IN (${Prisma.join([...input.clientIds])})`];
    /* Espera transferencia: va suelta aunque haya tenido una rechazada. */
    const awaitingReceipt = Prisma.sql`(p."status" IN (${Prisma.join(awaiting)}) AND t."rechargeStatus" <> ${TransactionRechargeStatus.REJECTED})`;
    const rowKey = Prisma.sql`CASE WHEN ${awaitingReceipt} OR l."receiptId" IS NULL THEN 'recarga:' || t."id" ELSE l."receiptId" END`;
    const rowDate = Prisma.sql`CASE WHEN ${awaitingReceipt} OR l."receiptId" IS NULL THEN t."createdAt" ELSE l."createdAt" END`;
    if (term) {
      const pattern = containsPattern(term);
      filters.push(Prisma.sql`(t."code" ILIKE ${pattern}
        OR EXISTS (SELECT 1 FROM "PaymentReceiptAllocation" sa JOIN "PaymentReceipt" sr ON sr."id" = sa."receiptId" WHERE sa."paymentId" = p."id" AND sr."code" ILIKE ${pattern})
        ${searchClientIds.length ? Prisma.sql`OR t."clientId" IN (${Prisma.join(searchClientIds)})` : Prisma.empty})`);
    }
    if (input.platform) filters.push(Prisma.sql`EXISTS (SELECT 1 FROM "TransactionDetail" d WHERE d."transactionId" = t."id" AND d."platformSnapshot" = ${input.platform})`);
    if (input.dateFrom) filters.push(Prisma.sql`${rowDate} >= ${input.dateFrom}`);
    if (input.dateTo) filters.push(Prisma.sql`${rowDate} <= ${input.dateTo}`);

    /* Cada recarga con su transferencia más reciente (índice paymentId, createdAt). */
    const rows = Prisma.sql`
      SELECT t."id" AS "transactionId", ${rowKey} AS "key", ${rowDate} AS "date"
      FROM "RechargeTransaction" t
      JOIN "Payment" p ON p."transactionId" = t."id"
      LEFT JOIN LATERAL (
        SELECT a."receiptId", r."createdAt" FROM "PaymentReceiptAllocation" a JOIN "PaymentReceipt" r ON r."id" = a."receiptId"
        WHERE a."paymentId" = p."id" ORDER BY a."createdAt" DESC, a."id" DESC LIMIT 1
      ) l ON TRUE
      WHERE ${Prisma.join(filters, " AND ")}`;
    const [pageRows, countRows] = await Promise.all([
      this.prisma.$queryRaw<{ transactionId: string; key: string; rank: bigint }[]>`
        WITH "rows" AS (${rows}),
        "groups" AS (SELECT "key", MAX("date") AS "date" FROM "rows" GROUP BY "key"),
        "ranked" AS (SELECT "key", ROW_NUMBER() OVER (ORDER BY "date" DESC, "key" DESC) AS "rank" FROM "groups")
        SELECT "rows"."transactionId", "ranked"."key", "ranked"."rank" FROM "ranked" JOIN "rows" ON "rows"."key" = "ranked"."key"
        WHERE "ranked"."rank" > ${offset(input.page, input.pageSize)} AND "ranked"."rank" <= ${offset(input.page, input.pageSize) + input.pageSize}`,
      this.prisma.$queryRaw<{ total: bigint }[]>`WITH "rows" AS (${rows}) SELECT COUNT(DISTINCT "key") AS "total" FROM "rows"`,
    ]);

    const receiptIds = [...new Set(pageRows.map((row) => row.key).filter((key) => !key.startsWith("recarga:")))];
    const transactionIds = pageRows.map((row) => row.transactionId);
    const [records, receipts, invoices] = await Promise.all([
      this.prisma.rechargeTransaction.findMany({ where: { id: { in: transactionIds } }, select: transactionListSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
      this.prisma.paymentReceipt.findMany({ where: { id: { in: receiptIds } }, select: { id: true, code: true, originalName: true, createdAt: true } }),
      this.prisma.invoice.findMany({ where: { transactionId: { in: transactionIds }, documentUrl: { not: null } }, select: { transactionId: true, invoiceNumber: true, documentUrl: true } }),
    ]);
    const receiptById = new Map(receipts.map((receipt) => [receipt.id, receipt]));
    const keyOf = new Map(pageRows.map((row) => [row.transactionId, row.key]));
    const keys = [...new Map(pageRows.map((row) => [row.key, Number(row.rank)])).entries()].sort((a, b) => a[1] - b[1]).map(([key]) => key);
    const groups = keys.map((key): ClientPaymentGroupView => {
      const members = records.filter((record) => keyOf.get(record.id) === key);
      const receipt = receiptById.get(key);
      const total = members.reduce((sum, record) => sum.add(record.totalAmount), new Prisma.Decimal(0));
      return {
        key,
        paymentCode: receipt?.code ?? null,
        date: (receipt?.createdAt ?? members[0]!.createdAt).toISOString(),
        paymentStatus: (members[0]?.payment?.status as TransactionPaymentStatus | undefined) ?? null,
        totalAmount: money(total),
        recharges: members.map(toTransactionListItem),
        receipt: receipt ? { id: receipt.id, originalName: receipt.originalName } : null,
        invoices: invoices
          .filter((invoice) => members.some((record) => record.id === invoice.transactionId))
          .map((invoice) => ({ transactionId: invoice.transactionId, invoiceNumber: invoice.invoiceNumber, documentUrl: invoice.documentUrl! })),
      };
    });
    return page(groups, input.page, input.pageSize, Number(countRows[0]?.total ?? 0));
  }

  async findTransactionDetailByClient(
    input: { transactionId: string; clientIds: readonly string[] },
  ): Promise<ClientTransactionDetailView | null> {
    // Ownership is part of the database predicate: callers cannot distinguish
    // an unknown transaction from a transaction belonging to another client.
    const record = await this.prisma.rechargeTransaction.findFirst({
      where: { id: input.transactionId, clientId: { in: [...input.clientIds] } },
      select: clientDetailSelect,
    });
    return record ? toClientDetail(record) : null;
  }

  async listTransactions(input: AdminTransactionFilters): Promise<AdminTransactionPage> {
    const where: Prisma.RechargeTransactionWhereInput = {
      ...(await this.transactionSearch(input.search)),
      ...managedClient(input),
      clientId: input.clientId,
      rechargeStatus: input.rechargeStatus,
      accountTypeSnapshot: input.accountType,
      payment: input.paymentStatus ? { is: { status: input.paymentStatus } } : undefined,
      createdAt: dateRange(input.dateFrom, input.dateTo),
    };
    // Los totales se agregan sobre el mismo predicado que la pagina, de modo que
    // el resumen describe el filtro completo y no solo las filas visibles.
    const [result, totals, payments, unpaid] = await Promise.all([
      this.listTransactionPage(where, input.page, input.pageSize),
      this.prisma.rechargeTransaction.aggregate({ where, _sum: { pautaAmount: true, totalAmount: true } }),
      this.prisma.paymentReceiptAllocation.groupBy({
        by: ["receiptId"],
        where: { receipt: { status: { not: "REJECTED" } }, payment: { transaction: where } },
      }),
      this.prisma.rechargeTransaction.count({ where: { AND: [where, { OR: [{ payment: null }, { payment: { is: { receiptAllocations: { none: {} } } } }] }] } }),
    ]);
    return {
      ...result,
      items: await this.withPaymentRecharges(result.items, input),
      totals: {
        pautaAmount: money(totals._sum.pautaAmount ?? new Prisma.Decimal(0)),
        totalAmount: money(totals._sum.totalAmount ?? new Prisma.Decimal(0)),
        payments: payments.length,
        unpaid,
      },
    };
  }

  /* Cuántas recargas cubre el pago de cada fila, contadas con el mismo recorte
     del gestor que el listado: buscar ese código muestra exactamente esas. */
  private async withPaymentRecharges(items: readonly TransactionListItemView[], scope: AdminTransactionFilters): Promise<TransactionListItemView[]> {
    const codes = [...new Set(items.flatMap((item) => item.paymentCode ? [item.paymentCode] : []))];
    if (!codes.length) return [...items];
    const allocations = await this.prisma.paymentReceiptAllocation.findMany({
      where: { receipt: { code: { in: codes } }, payment: { transaction: managedClient(scope) } },
      select: { receipt: { select: { code: true } } },
    });
    const counts = new Map<string, number>();
    for (const { receipt } of allocations) counts.set(receipt.code, (counts.get(receipt.code) ?? 0) + 1);
    return items.map((item) => item.paymentCode ? { ...item, paymentRecharges: counts.get(item.paymentCode) ?? 1 } : item);
  }

  /* findFirst y no findUnique: con el recorte del gestor la busqueda deja de
     ser por clave unica. Una transaccion ajena devuelve null, y el caso de uso
     la convierte en 404. */
  async findTransactionDetail(transactionId: string, managerId?: string): Promise<AdminTransactionDetailView | null> {
    const record = await this.prisma.rechargeTransaction.findFirst({
      where: { id: transactionId, ...managedClient({ managerId }) },
      select: adminDetailSelect,
    });
    if (!record) return null;
    /* Las verificaciones de las transferencias que cubren el pago de esta
       recarga, también las que pagan otras recargas a la vez. */
    const verifications = await this.prisma.transactionVerification.findMany({
      where: { receipt: { allocations: { some: { payment: { transactionId } } } } },
      include: verificationAdminInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return toAdminDetail(record, verifications);
  }

  async listVerifications(
    input: VerificationFilters,
  ): Promise<PageResult<VerificationListItemView>> {
    const term = input.search?.trim();
    let search: Prisma.TransactionVerificationWhereInput = {};
    if (term) {
      /* Cliente y banco sin mayúsculas ni tildes; los códigos solo sin mayúsculas. */
      const [clientIds, ocrIds] = await Promise.all([
        idsMatchingText(this.prisma, "Client", ["name"], term),
        idsMatchingText(this.prisma, "OcrResult", ["bank"], term),
      ]);
      search = {
        OR: [
          { receipt: { is: paymentCodeWhere(term) } },
          { receipt: { is: { allocations: { some: { payment: { transaction: { code: containsIgnoringCase(term) } } } } } } },
          { receipt: { is: { clientId: { in: clientIds } } } },
          { ocrResult: { is: { id: { in: ocrIds } } } },
          { ocrResult: { is: { detectedTransactionCode: containsIgnoringCase(term) } } },
        ],
      };
    }
    /* Cliente y gestor se combinan dentro del mismo filtro de relacion: dos
       claves `receipt` separadas se pisarian y el recorte desapareceria. Una
       transferencia puede pagar varias sucursales de una empresa: el filtro de
       cliente la encuentra por cualquiera de ellas, y el gestor solo la ve si
       todas son de su cartera. */
    const receiptFilter = {
      ...(input.clientId ? { OR: [{ clientId: input.clientId }, { allocations: { some: { payment: { is: { transaction: { is: { clientId: input.clientId } } } } } } }] } : {}),
      ...receiptOwnershipWhere(input),
    } as Prisma.PaymentReceiptWhereInput;
    const where: Prisma.TransactionVerificationWhereInput = {
      ...search,
      status: input.status ?? verificationStatusFilter(input.scope),
      ...(Object.keys(receiptFilter).length ? { receipt: { is: receiptFilter } } : {}),
      ocrResult: input.bank ? { is: { bank: containsIgnoringCase(input.bank) } } : undefined,
      createdAt: dateRange(input.dateFrom, input.dateTo),
    };
    const [records, totalItems] = await Promise.all([
      this.prisma.transactionVerification.findMany({
        where,
        select: {
          id: true,
          status: true,
          expectedAmount: true,
          detectedAmount: true,
          amountMatches: true,
          issues: true,
          receiptId: true,
          createdAt: true,
          decidedAt: true,
          decidedBy: true,
          reviewReason: true,
          receipt: { select: { code: true, mimeType: true, clientId: true, client: { select: { name: true } }, group: { select: { name: true } }, ...coveredPaymentsInclude } },
          ocrResult: { select: { bank: true, confidence: true, detectedTransactionCode: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: offset(input.page, input.pageSize),
        take: input.pageSize,
      }),
      this.prisma.transactionVerification.count({ where }),
    ]);

    const names = await resolveInternalNames(this.prisma, records.map((record) => record.decidedBy));
    const items: VerificationListItemView[] = records.map((record) => ({
      id: record.id,
      code: record.receipt.code,
      payments: toVerificationPayments(record.receipt.allocations),
      clientId: record.receipt.clientId,
      /* Si paga varias sucursales, la fila es de la empresa; cada pago dice
         de qué sucursal es. */
      clientName: record.receipt.group?.name ?? record.receipt.client.name,
      status: record.status as VerificationStatus,
      requestedPautaAmount: pautaTotal(record.receipt.allocations),
      expectedTransferAmount: money(record.expectedAmount),
      detectedTransferAmount: nullableMoney(record.detectedAmount),
      amountDifference: record.detectedAmount === null ? null : money(record.detectedAmount.minus(record.expectedAmount)),
      amountMatches: record.amountMatches,
      bank: record.ocrResult?.bank ?? null,
      bankReference: record.ocrResult?.detectedTransactionCode ?? null,
      confidence: nullableNumber(record.ocrResult?.confidence),
      issues: parseIssues(record.issues),
      receiptId: record.receiptId,
      receiptContentUrl: `/api/v1/files/receipts/${record.receiptId}/content`,
      receiptMimeType: record.receipt.mimeType,
      decidedAt: iso(record.decidedAt),
      decidedBy: record.decidedBy,
      decidedByName: record.decidedBy ? names.get(record.decidedBy) ?? null : null,
      reviewReason: record.reviewReason,
      createdAt: record.createdAt.toISOString(),
    }));
    return page(items, input.page, input.pageSize, totalItems);
  }

  private async listTransactionPage(
    where: Prisma.RechargeTransactionWhereInput,
    pageNumber: number,
    pageSize: number,
  ): Promise<PageResult<TransactionListItemView>> {
    const [records, totalItems] = await Promise.all([
      this.prisma.rechargeTransaction.findMany({
        where,
        select: transactionListSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: offset(pageNumber, pageSize),
        take: pageSize,
      }),
      this.prisma.rechargeTransaction.count({ where }),
    ]);
    return page(records.map(toTransactionListItem), pageNumber, pageSize, totalItems);
  }
}

function toTransactionListItem(record: TransactionListRecord): TransactionListItemView {
  return {
    pausedDetails: record.details.filter((detail) => detail.pausedAt && !["COMPLETED", "REJECTED"].includes(detail.status)).length,
    id: record.id,
    code: record.code,
    paymentCode: record.payment?.receiptAllocations[0]?.receipt.code ?? null,
    clientId: record.clientId,
    clientName: record.client.name,
    accountId: record.accountId,
    accountTypeSnapshot: record.accountTypeSnapshot as AccountType,
    rechargeStatus: record.rechargeStatus as TransactionRechargeStatus,
    paymentStatus: record.payment?.status as TransactionPaymentStatus | undefined ?? null,
    pautaAmount: money(record.pautaAmount),
    totalAmount: money(record.totalAmount),
    platforms: record.details.map((detail) => detail.platformSnapshot as AdvertisingPlatform),
    dueDate: iso(record.payment?.dueDate),
    createdAt: record.createdAt.toISOString(),
  };
}

function toClientDetail(record: ClientDetailRecord): ClientTransactionDetailView {
  return {
    id: record.id,
    code: record.code,
    clientId: record.clientId,
    accountId: record.accountId,
    accountTypeSnapshot: record.accountTypeSnapshot as AccountType,
    creditDaysSnapshot: record.creditDaysSnapshot,
    rechargeStatus: record.rechargeStatus as TransactionRechargeStatus,
    pautaAmount: money(record.pautaAmount),
    isdAmount: money(record.isdAmount),
    agencyFeeAmount: money(record.agencyFeeAmount),
    vatBaseAmount: money(record.vatBaseAmount),
    vatAmount: money(record.vatAmount),
    totalAmount: money(record.totalAmount),
    isdRate: rate(record.isdRateSnapshot),
    agencyFeeRate: rate(record.agencyFeeRateSnapshot),
    vatRate: rate(record.vatRateSnapshot),
    completedAt: iso(record.completedAt),
    createdAt: record.createdAt.toISOString(),
    details: record.details.map(toDetail),
    payment: record.payment ? toPayment(record.payment) : null,
    invoice: record.invoice ? toInvoice(record.invoice) : null,
    verification: latestVerification(record.payment),
  };
}

function toAdminDetail(record: AdminDetailRecord, verifications: readonly VerificationAdminRecord[]): AdminTransactionDetailView {
  return {
    ...toClientDetail(record),
    clientName: record.client.name,
    verifications: verifications.map(toVerification),
  };
}

/* La verificación más reciente de las transferencias que cubren el pago. */
function latestVerification(payment: ClientDetailRecord["payment"]): ClientTransactionDetailView["verification"] {
  const latest = (payment?.receiptAllocations ?? [])
    .map((allocation) => allocation.receipt.verification)
    .filter((verification): verification is NonNullable<typeof verification> => verification !== null)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  return latest ? { status: latest.status as VerificationStatus, reviewReason: latest.reviewReason, updatedAt: latest.updatedAt.toISOString() } : null;
}

type CoveredAllocation = Readonly<{ payment: Readonly<{ id: string; expectedAmount: Prisma.Decimal; dueDate: Date | null; transaction: Readonly<{ id: string; code: string; pautaAmount: Prisma.Decimal; clientId: string; client: Readonly<{ name: string }> }> }> }>;

function toVerificationPayments(allocations: readonly CoveredAllocation[]): VerificationPaymentView[] {
  return allocations.map(({ payment }) => ({
    paymentId: payment.id,
    transactionId: payment.transaction.id,
    transactionCode: payment.transaction.code,
    clientId: payment.transaction.clientId,
    clientName: payment.transaction.client.name,
    expectedAmount: money(payment.expectedAmount),
    pautaAmount: money(payment.transaction.pautaAmount),
    dueDate: iso(payment.dueDate),
  }));
}

function pautaTotal(allocations: readonly CoveredAllocation[]): number {
  return money(allocations.reduce((sum, { payment }) => sum.plus(payment.transaction.pautaAmount), new Prisma.Decimal(0)));
}

function toDetail(record: ClientDetailRecord["details"][number]): TransactionDetailQueryView {
  return {
    version: record.version,
    pausedAt: ["COMPLETED", "REJECTED"].includes(record.status) ? null : iso(record.pausedAt),
    pautaStatus: record.pauta.status as PautaStatus,
    id: record.id,
    pautaId: record.pautaId,
    platform: record.platformSnapshot as AdvertisingPlatform,
    externalAccountId: record.externalAccountSnapshot,
    requestedAmount: money(record.requestedAmount),
    isdAmount: money(record.isdAmount),
    agencyFeeAmount: money(record.agencyFeeAmount),
    vatBaseAmount: money(record.vatBaseAmount),
    vatAmount: money(record.vatAmount),
    totalAmount: money(record.totalAmount),
    effectiveRechargeAmount: nullableMoney(record.effectiveRechargeAmount),
    status: record.status as TransactionDetailStatus,
    effectiveRechargeDate: iso(record.effectiveRechargeDate),
    completedAt: iso(record.completedAt),
  };
}

function toPayment(record: NonNullable<ClientDetailRecord["payment"]>): TransactionPaymentQueryView {
  return {
    id: record.id,
    status: record.status as TransactionPaymentStatus,
    expectedAmount: money(record.expectedAmount),
    confirmedAmount: nullableMoney(record.confirmedAmount),
    dueDate: iso(record.dueDate),
    confirmedAt: iso(record.confirmedAt),
    createdAt: record.createdAt.toISOString(),
    receipts: record.receiptAllocations.map((allocation) => toReceipt(allocation.receipt)),
  };
}

function toReceipt(record: Readonly<{ id: string; code: string; originalName: string; mimeType: string; size: number; url: string; status: string; createdAt: Date }>): PaymentReceiptClientView {
  return {
    id: record.id,
    code: record.code,
    originalName: record.originalName,
    mimeType: record.mimeType,
    size: record.size,
    url: record.url,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
  };
}

function toInvoice(record: NonNullable<ClientDetailRecord["invoice"]>): InvoiceQueryView {
  return {
    id: record.id,
    invoiceNumber: record.invoiceNumber,
    status: record.status as InvoiceStatus,
    issuedAt: record.issuedAt.toISOString(),
    pautaSubtotal: money(record.pautaSubtotal),
    isdAmount: money(record.isdAmount),
    agencyFeeAmount: money(record.agencyFeeAmount),
    vatBaseAmount: money(record.vatBaseAmount),
    vatAmount: money(record.vatAmount),
    totalAmount: money(record.totalAmount),
    documentUrl: record.documentUrl,
    fiscalNumber: record.fiscalNumber,
  };
}

function toVerification(record: VerificationAdminRecord): VerificationAdminView {
  return {
    id: record.id,
    code: record.receipt.code,
    status: record.status as VerificationStatus,
    payments: toVerificationPayments(record.receipt.allocations),
    requestedPautaAmount: pautaTotal(record.receipt.allocations),
    expectedTransferAmount: money(record.expectedAmount),
    detectedTransferAmount: nullableMoney(record.detectedAmount),
    amountDifference: record.detectedAmount === null ? null : money(record.detectedAmount.minus(record.expectedAmount)),
    expectedAmount: money(record.expectedAmount),
    detectedAmount: nullableMoney(record.detectedAmount),
    amountMatches: record.amountMatches,
    issues: parseIssues(record.issues),
    requiresManualReview: record.requiresManualReview,
    decidedBy: record.decidedBy,
    decidedAt: iso(record.decidedAt),
    decisionNotes: record.decisionNotes,
    reviewReason: record.reviewReason,
    rejectionReason: record.rejectionReason,
    decisionAudit: record.decisionAudits[0] ? {
      previousStatus: record.decisionAudits[0].previousStatus,
      resultingStatus: record.decisionAudits[0].resultingStatus,
      decision: record.decisionAudits[0].decision as "APPROVE" | "REJECT" | "REVIEW",
      administratorUserId: record.decisionAudits[0].administratorUserId,
      notes: record.decisionAudits[0].notes,
      reviewReason: record.decisionAudits[0].reviewReason,
      rejectionReason: record.decisionAudits[0].rejectionReason,
      createdAt: record.decisionAudits[0].createdAt.toISOString(),
    } : null,
    receipt: { ...toReceipt(record.receipt), checksum: record.receipt.checksum },
    ocr: record.ocrResult ? {
      id: record.ocrResult.id,
      bank: record.ocrResult.bank,
      detectedAmount: nullableMoney(record.ocrResult.detectedAmount),
      detectedDate: iso(record.ocrResult.detectedDate),
      transactionCode: record.ocrResult.detectedTransactionCode,
      originator: record.ocrResult.originator,
      confidence: nullableNumber(record.ocrResult.confidence),
      rawText: record.ocrResult.rawText,
      failureReason: record.ocrResult.failureReason,
      createdAt: record.ocrResult.createdAt.toISOString(),
    } : null,
    createdAt: record.createdAt.toISOString(),
  };
}

function parseIssues(value: string): readonly VerificationIssue[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((issue): issue is VerificationIssue => typeof issue === "string") : [];
  } catch {
    return [];
  }
}

function dateRange(from?: Date, to?: Date): Prisma.DateTimeFilter | undefined {
  return from || to ? { gte: from, lte: to } : undefined;
}
function verificationStatusFilter(scope: VerificationFilters["scope"]): Prisma.StringFilter | undefined {
  if (scope === "ALL") return undefined;
  if (scope === "APPROVED") return { equals: VerificationStatus.APPROVED };
  if (scope === "REJECTED") return { equals: VerificationStatus.REJECTED };
  return { in: [VerificationStatus.UNDER_REVIEW, VerificationStatus.AUTOMATICALLY_VERIFIED] };
}
function offset(pageNumber: number, pageSize: number): number { return (pageNumber - 1) * pageSize; }
function page<T>(items: readonly T[], pageNumber: number, pageSize: number, totalItems: number): PageResult<T> {
  return { items, page: pageNumber, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}
/* Búsqueda por código o nombre de cliente, compartida por el listado del admin y
   el del propio cliente para que una y otra encuentren lo mismo. */
/* Recorte de cartera: sin gestor no hay clave y la consulta no se toca; con
   gestor, la transaccion tiene que pertenecer a un cliente suyo. */
/* Recorte del gestor y filtro de «sin asignar», los dos sobre la relacion con
   el cliente, que es de quien cuelga la pertenencia. */
function managedClient(scope: Readonly<{ managerId?: string; unassigned?: boolean }>): Prisma.RechargeTransactionWhereInput {
  const where = clientOwnershipWhere(scope);
  return Object.keys(where).length ? { client: { is: where as Prisma.ClientWhereInput } } : {};
}

/* La transferencia por su código, tal como lo teclearon. */
function paymentCodeWhere(term: string): Prisma.PaymentReceiptWhereInput {
  return { code: containsIgnoringCase(term) };
}

function money(value: Prisma.Decimal): number { return Number(value.toFixed(2)); }
/* Las tarifas se guardan como fraccion (0.05), no como porcentaje. */
function rate(value: Prisma.Decimal): number { return Number(value.toString()); }
function nullableMoney(value: Prisma.Decimal | null | undefined): number | null { return value == null ? null : money(value); }
function nullableNumber(value: Prisma.Decimal | null | undefined): number | null { return value == null ? null : Number(value.toString()); }
function iso(value: Date | null | undefined): string | null { return value?.toISOString() ?? null; }
