import { RECHARGE_CODE_PREFIX } from "../../domain/value-objects/codes";
import { Injectable } from "@nestjs/common";
import { Prisma } from "../../../../database/prisma-client";
import { PrismaService } from "../../../../database/prisma.service";
import {
  InvoiceAuthorizationPersistencePort,
  InvoiceAuthorizationRequest,
  InvoiceClaim,
  InvoiceDocumentSource,
  RetryReset,
  UnauthorizedInvoice,
} from "../../application/ports/invoice-issuer.ports";
import { InvoiceStatus } from "../../domain/model/domain-status";
import { AccountType } from "../../domain/recharge.types";
import { decimalToMonetaryAmount } from "./prisma-multi-recharge.repository";
import { appendBusinessEvents } from "../../../../common/events/outbox";
import { INVOICE_STUCK_AFTER_ATTEMPTS } from "../../../../common/events/business-events";

const platformNames: Record<string, string> = { META: "Meta", GOOGLE: "Google", TIKTOK: "TikTok" };

/* Lo que hace falta para saber qué «Transacción» lleva la factura. */
const paymentCodeSelect = {
  code: true,
  // Las rechazadas no cuentan: ese pago no se hizo con ellas.
  payment: { select: { receiptAllocations: { where: { receipt: { status: { not: "REJECTED" } } }, select: { receipt: { select: { code: true, createdAt: true } } } } } },
} as const;

const requestSelect = {
  id: true, invoiceNumber: true, status: true, issuedAt: true, authorizationAttempts: true, authorizationNumber: true, authorizedAt: true, externalReference: true, fiscalNumber: true,
  pautaSubtotal: true, isdAmount: true, agencyFeeAmount: true, vatBaseAmount: true, vatAmount: true, totalAmount: true,
  transaction: {
    select: {
      ...paymentCodeSelect,
      clientId: true,
      accountTypeSnapshot: true,
      creditDaysSnapshot: true,
      client: { select: { name: true, ruc: true, email: true, address: true, phone: true, managerId: true, group: { select: { legalName: true } } } },
      details: {
        select: { platformSnapshot: true, requestedAmount: true, vatBaseAmount: true, vatAmount: true, totalAmount: true },
        orderBy: { id: "asc" as const },
      },
    },
  },
} as const;

@Injectable()
export class PrismaInvoiceAuthorizationRepository implements InvoiceAuthorizationPersistencePort {
  constructor(private readonly prisma: PrismaService) {}

  /* Reserva atómica: el UPDATE condicionado bloquea la fila y PostgreSQL
     reevalúa la condición tras el bloqueo, así que de varios procesos
     simultáneos solo uno ve count = 1. */
  async claimForAuthorization(invoiceId: string, now: Date, claimUntil: Date): Promise<InvoiceClaim> {
    const claimed = await this.prisma.invoice.updateMany({
      where: { id: invoiceId, status: InvoiceStatus.ISSUED, authorizationNumber: null, OR: [{ authorizationClaimedUntil: null }, { authorizationClaimedUntil: { lte: now } }] },
      data: { authorizationClaimedUntil: claimUntil },
    });
    const record = await this.prisma.invoice.findUnique({ where: { id: invoiceId }, select: requestSelect });
    if (!record) return { kind: "NOT_FOUND" };
    if (record.authorizationNumber) return { kind: "ALREADY_AUTHORIZED" };
    if (record.status === InvoiceStatus.MANUAL) return { kind: "MANUAL" };
    if (claimed.count !== 1) return { kind: "IN_PROGRESS" };
    return { kind: "CLAIMED", request: toRequest(record), attempts: record.authorizationAttempts };
  }

  async markAuthorized(command: Parameters<InvoiceAuthorizationPersistencePort["markAuthorized"]>[0]): Promise<void> {
    await this.prisma.$transaction(async (database) => {
      const invoice = await database.invoice.update({
        where: { id: command.invoiceId },
        data: {
          authorizationNumber: command.authorization.authorizationNumber,
          authorizedAt: command.authorization.authorizedAt,
          fiscalNumber: command.authorization.fiscalNumber,
          externalReference: command.externalReference,
          ...(command.issuedAt ? { issuedAt: command.issuedAt } : {}),
          issuer: command.issuer,
          documentUrl: command.documentUrl,
          authorizationClaimedUntil: null,
          authorizationError: null,
          authorizationAttempts: 0,
          authorizationNextAttemptAt: null,
          version: { increment: 1 },
        },
        select: { id: true, transactionId: true },
      });
      await appendBusinessEvents(database, { type: "invoice.authorized", invoiceId: invoice.id, transactionId: invoice.transactionId });
    });
  }

  /* Solo si sigue sin autorizar: un proceso rezagado no deshace una
     autorización que otro ya guardó. */
  async markSubmitted(command: Parameters<InvoiceAuthorizationPersistencePort["markSubmitted"]>[0]): Promise<void> {
    await this.prisma.$transaction(async (database) => {
      const updated = await database.invoice.updateManyAndReturn({
        where: { id: command.invoiceId, authorizationNumber: null },
        data: {
          issuer: command.issuer,
          externalReference: command.externalReference,
          fiscalNumber: command.fiscalNumber,
          ...(command.issuedAt ? { issuedAt: command.issuedAt } : {}),
          authorizationClaimedUntil: null,
          authorizationError: command.error?.slice(0, 500) ?? null,
          /* Rechazada: cuenta como fallo y espera. Enviada y a la espera del
             SRI: se consulta en cada ciclo. */
          ...(command.error
            ? { authorizationAttempts: { increment: 1 }, authorizationNextAttemptAt: command.nextAttemptAt ?? null }
            : { authorizationAttempts: 0, authorizationNextAttemptAt: null }),
          version: { increment: 1 },
        },
        select: stuckSelect,
      });
      await appendStuckInvoices(database, updated);
    });
  }

  async releaseAfterFailure(command: Parameters<InvoiceAuthorizationPersistencePort["releaseAfterFailure"]>[0]): Promise<void> {
    await this.prisma.$transaction(async (database) => {
      const updated = await database.invoice.updateManyAndReturn({
        where: { id: command.invoiceId, authorizationNumber: null },
        data: {
          authorizationClaimedUntil: null,
          authorizationError: command.reason.slice(0, 500),
          authorizationAttempts: { increment: 1 },
          authorizationNextAttemptAt: command.nextAttemptAt ?? null,
        },
        select: stuckSelect,
      });
      await appendStuckInvoices(database, updated);
    });
  }

  async resetAuthorizationRetry(invoiceId: string): Promise<RetryReset> {
    const reset = await this.prisma.invoice.updateMany({
      where: { id: invoiceId, status: InvoiceStatus.ISSUED, authorizationNumber: null },
      data: { authorizationAttempts: 0, authorizationNextAttemptAt: null },
    });
    if (reset.count === 1) return "RESET";
    return (await this.prisma.invoice.findUnique({ where: { id: invoiceId }, select: { id: true } })) ? "NOT_PENDING" : "NOT_FOUND";
  }

  async listUnauthorized(limit: number): Promise<readonly UnauthorizedInvoice[]> {
    const records = await this.prisma.invoice.findMany({
      where: { status: InvoiceStatus.ISSUED, authorizationNumber: null },
      select: {
        id: true, invoiceNumber: true, totalAmount: true, createdAt: true, externalReference: true, fiscalNumber: true,
        authorizationError: true, authorizationAttempts: true, authorizationNextAttemptAt: true,
        issuedAt: true,
        transaction: { select: { ...paymentCodeSelect, client: { select: { name: true } } } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    return records.map((record) => ({
      invoiceId: record.id,
      invoiceNumber: record.invoiceNumber,
      paymentCode: invoicePaymentCode(record),
      clientName: record.transaction.client.name,
      totalAmount: decimalToMonetaryAmount(record.totalAmount).toMajorUnits(),
      createdAt: record.createdAt,
      externalReference: record.externalReference,
      fiscalNumber: record.fiscalNumber,
      reason: record.authorizationError,
      attempts: record.authorizationAttempts,
      nextAttemptAt: record.authorizationNextAttemptAt,
    }));
  }

  async listPendingAuthorization(now: Date, limit: number): Promise<readonly string[]> {
    const records = await this.prisma.invoice.findMany({
      where: {
        status: InvoiceStatus.ISSUED,
        authorizationNumber: null,
        AND: [
          { OR: [{ authorizationClaimedUntil: null }, { authorizationClaimedUntil: { lte: now } }] },
          { OR: [{ authorizationNextAttemptAt: null }, { authorizationNextAttemptAt: { lte: now } }] },
        ],
      },
      select: { id: true },
      orderBy: [{ issuedAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    return records.map((record) => record.id);
  }

  async loadDocumentSource(invoiceId: string): Promise<InvoiceDocumentSource | null> {
    const record = await this.prisma.invoice.findUnique({ where: { id: invoiceId }, select: requestSelect });
    if (!record) return null;
    return {
      request: toRequest(record),
      authorization: record.authorizationNumber && record.authorizedAt
        ? { authorizationNumber: record.authorizationNumber, authorizedAt: record.authorizedAt, fiscalNumber: record.fiscalNumber }
        : null,
      owner: { clientId: record.transaction.clientId, managerId: record.transaction.client.managerId },
    };
  }
}

type RequestRecord = Prisma.InvoiceGetPayload<{ select: typeof requestSelect }>;

/* Siempre el mismo para una factura, la descargue quien la descargue y cuando
   sea: la transferencia más reciente (no rechazada) subida hasta su emisión. Una posterior
   (el pospago que se paga después) no cambia lo que ya autorizó el SRI. */
type PaymentCodeRecord = Readonly<{ issuedAt: Date; transaction: Prisma.RechargeTransactionGetPayload<{ select: typeof paymentCodeSelect }> }>;

function invoicePaymentCode(record: PaymentCodeRecord): string | null {
  const { code, payment } = record.transaction;
  if (!code.startsWith(RECHARGE_CODE_PREFIX)) return code;
  const receipts = (payment?.receiptAllocations ?? []).map((allocation) => allocation.receipt).filter((receipt) => receipt.createdAt <= record.issuedAt);
  receipts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return receipts[0]?.code ?? null;
}

/* A quién se factura. Una sucursal comparte el RUC de su empresa, y el SRI
   pide la razón social del dueño del RUC: la factura va a nombre de la
   empresa y el local queda dicho en «Sucursal». Un cliente suelto, al suyo. */
function invoiceCustomer(client: RequestRecord["transaction"]["client"]): InvoiceAuthorizationRequest["customer"] {
  const contact = { ruc: client.ruc, email: client.email, address: client.address, phone: client.phone };
  return client.group ? { ...contact, name: client.group.legalName, branch: client.name } : { ...contact, name: client.name };
}

function toRequest(record: RequestRecord): InvoiceAuthorizationRequest {
  const { client, accountTypeSnapshot, creditDaysSnapshot } = record.transaction;
  const postpaid = accountTypeSnapshot === AccountType.POSTPAID;
  return {
    invoiceId: record.id,
    invoiceNumber: record.invoiceNumber,
    transactionCode: record.transaction.code,
    paymentCode: invoicePaymentCode(record),
    issuedAt: record.issuedAt,
    customer: invoiceCustomer(client),
    lines: record.transaction.details.map((detail) => ({
      platform: detail.platformSnapshot,
      description: `Recarga publicitaria ${platformNames[detail.platformSnapshot] ?? detail.platformSnapshot}`,
      amount: decimalToMonetaryAmount(detail.requestedAmount),
      vatBaseAmount: decimalToMonetaryAmount(detail.vatBaseAmount),
      vatAmount: decimalToMonetaryAmount(detail.vatAmount),
      totalAmount: decimalToMonetaryAmount(detail.totalAmount),
    })),
    payment: { mode: postpaid ? "POSTPAID" : "PREPAID", creditDays: postpaid ? creditDaysSnapshot : null },
    externalReference: record.externalReference,
    totals: {
      pautaAmount: decimalToMonetaryAmount(record.pautaSubtotal),
      isdAmount: decimalToMonetaryAmount(record.isdAmount),
      agencyFeeAmount: decimalToMonetaryAmount(record.agencyFeeAmount),
      vatBaseAmount: decimalToMonetaryAmount(record.vatBaseAmount),
      vatAmount: decimalToMonetaryAmount(record.vatAmount),
      totalAmount: decimalToMonetaryAmount(record.totalAmount),
    },
  };
}

const stuckSelect = { id: true, transactionId: true, authorizationAttempts: true } as const;

/* Una sola vez por racha: al llegar justo al umbral. Los fallos siguientes
   no repiten el aviso; un reintento manual pone el contador a cero. */
async function appendStuckInvoices(database: Prisma.TransactionClient, invoices: readonly Readonly<{ id: string; transactionId: string; authorizationAttempts: number }>[]) {
  await appendBusinessEvents(database, ...invoices
    .filter((invoice) => invoice.authorizationAttempts === INVOICE_STUCK_AFTER_ATTEMPTS)
    .map((invoice) => ({ type: "invoice.stuck" as const, invoiceId: invoice.id, transactionId: invoice.transactionId, attempts: invoice.authorizationAttempts })));
}
