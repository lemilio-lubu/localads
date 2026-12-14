import {
  InvoiceStatus,
  PautaStatus,
  TransactionDetailStatus,
  TransactionPaymentStatus,
  TransactionRechargeStatus,
} from "../../domain/model/domain-status";
import { AccountType, AdvertisingPlatform, VerificationIssue, VerificationStatus } from "../../domain/recharge.types";

export type PageRequest = Readonly<{ page: number; pageSize: number }>;
export type PageResult<T> = Readonly<{
  items: readonly T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}>;

export type PautaQueryView = Readonly<{
  id: string;
  platform: AdvertisingPlatform;
  externalAccountId: string | null;
  status: PautaStatus;
  currentBalance: number;
  /** Aprobado y aún sin acreditar en la plataforma. No forma parte del saldo
   *  (BR-038): pasa a currentBalance cuando el equipo completa el detalle. */
  pendingAmount: number;
  activatedAt: string | null;
  lastRechargeAt: string | null;
}>;

export type WalletOverviewView = Readonly<{
  balanceTotal: number;
  pendingTotal: number;
  pautas: readonly PautaQueryView[];
}>;

/**
 * Todo lo que el formulario de recarga necesita para que el cliente decida con
 * la informacion a la vista: saldo por pauta, condiciones de credito y las
 * tasas vigentes. Las tasas viajan como dato, no se codifican en el navegador,
 * para que el desglose que se previsualiza sea el mismo que se facturara.
 */
export type RechargeContextView = Readonly<{
  account: Readonly<{
    id: string;
    type: AccountType;
    creditDays: number;
    creditLimit: number;
    creditUsed: number;
    creditAvailable: number;
  }>;
  rates: Readonly<{
    isd: number;
    agencyFee: number;
    vat: number;
  }>;
  pautas: readonly PautaQueryView[];
}>;

export type TransactionListItemView = Readonly<{
  pausedDetails?: number;
  id: string;
  /* El código interno de la recarga («REC-…»; «TX-<uuid>» en las antiguas). */
  code: string;
  /* El código del pago que la cubre, el que ve el cliente; null mientras no
     se ha subido la transferencia. Si hubo varias (una rechazada y otra
     nueva), el de la más reciente. */
  paymentCode: string | null;
  /* Cuántas recargas cubre ese pago entre las que puede ver quien consulta
     (solo en el listado del admin/gestor). Con más de una, la fila lo dice. */
  paymentRecharges?: number;
  clientId: string;
  clientName: string;
  accountId: string;
  accountTypeSnapshot: AccountType;
  rechargeStatus: TransactionRechargeStatus;
  paymentStatus: TransactionPaymentStatus | null;
  pautaAmount: number;
  totalAmount: number;
  platforms: readonly AdvertisingPlatform[];
  dueDate: string | null;
  createdAt: string;
}>;

export type TransactionDetailQueryView = Readonly<{
  version?: number;
  pausedAt?: string | null;
  pautaStatus?: PautaStatus;
  id: string;
  pautaId: string;
  platform: AdvertisingPlatform;
  externalAccountId: string | null;
  requestedAmount: number;
  isdAmount: number;
  agencyFeeAmount: number;
  vatBaseAmount: number;
  vatAmount: number;
  totalAmount: number;
  effectiveRechargeAmount: number | null;
  status: TransactionDetailStatus;
  effectiveRechargeDate: string | null;
  completedAt: string | null;
}>;

export type PaymentReceiptClientView = Readonly<{
  id: string;
  /* El código del pago («TX-…»): uno por transferencia. */
  code: string;
  originalName: string;
  mimeType: string;
  size: number;
  url: string;
  status: string;
  createdAt: string;
}>;

export type TransactionPaymentQueryView = Readonly<{
  id: string;
  status: TransactionPaymentStatus;
  expectedAmount: number;
  confirmedAmount: number | null;
  dueDate: string | null;
  confirmedAt: string | null;
  createdAt: string;
  receipts: readonly PaymentReceiptClientView[];
}>;

export type InvoiceQueryView = Readonly<{
  id: string;
  invoiceNumber: string;
  status: InvoiceStatus;
  issuedAt: string;
  pautaSubtotal: number;
  isdAmount: number;
  agencyFeeAmount: number;
  vatBaseAmount: number;
  vatAmount: number;
  totalAmount: number;
  documentUrl: string | null;
  /** Número fiscal (001-001-000000123): el de Migo o el de la factura que AND hizo a mano. */
  fiscalNumber: string | null;
}>;

export type ClientTransactionDetailView = Readonly<{
  id: string;
  code: string;
  clientId: string;
  accountId: string;
  accountTypeSnapshot: AccountType;
  creditDaysSnapshot: number | null;
  rechargeStatus: TransactionRechargeStatus;
  pautaAmount: number;
  isdAmount: number;
  agencyFeeAmount: number;
  vatBaseAmount: number;
  vatAmount: number;
  totalAmount: number;
  isdRate: number;
  agencyFeeRate: number;
  vatRate: number;
  completedAt: string | null;
  createdAt: string;
  details: readonly TransactionDetailQueryView[];
  payment: TransactionPaymentQueryView | null;
  invoice: InvoiceQueryView | null;
  verification: Readonly<{
    status: VerificationStatus;
    reviewReason: string | null;
    updatedAt: string;
  }> | null;
}>;

export type OcrResultAdminView = Readonly<{
  id: string;
  bank: string | null;
  detectedAmount: number | null;
  detectedDate: string | null;
  transactionCode: string | null;
  originator: string | null;
  confidence: number | null;
  rawText: string | null;
  failureReason: string | null;
  createdAt: string;
}>;

/* Un pago que cubre la transferencia verificada. Pagar una recarga es un solo
   pago; el pago agrupado (pospago) trae varios, en el orden que eligió el cliente. */
export type VerificationPaymentView = Readonly<{
  paymentId: string;
  transactionId: string;
  transactionCode: string;
  /* La sucursal de la recarga: una transferencia puede pagar varias de una
     misma empresa. */
  clientId: string;
  clientName: string;
  expectedAmount: number;
  pautaAmount: number;
  dueDate: string | null;
}>;

export type VerificationAdminView = Readonly<{
  id: string;
  /* El código del pago que se verifica. */
  code: string;
  status: VerificationStatus;
  payments: readonly VerificationPaymentView[];
  /* Suma de la pauta de todas las recargas cubiertas. */
  requestedPautaAmount: number;
  expectedTransferAmount: number;
  detectedTransferAmount: number | null;
  amountDifference: number | null;
  /** @deprecated Use expectedTransferAmount. */
  expectedAmount: number;
  /** @deprecated Use detectedTransferAmount. */
  detectedAmount: number | null;
  amountMatches: boolean | null;
  issues: readonly VerificationIssue[];
  requiresManualReview: boolean;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNotes: string | null;
  reviewReason: string | null;
  rejectionReason: string | null;
  decisionAudit: null | Readonly<{
    previousStatus: string;
    resultingStatus: string;
    decision: "APPROVE" | "REJECT" | "REVIEW";
    administratorUserId: string;
    notes: string | null;
    reviewReason: string | null;
    rejectionReason: string | null;
    createdAt: string;
  }>;
  receipt: PaymentReceiptClientView & Readonly<{ checksum: string }>;
  ocr: OcrResultAdminView | null;
  createdAt: string;
}>;

export type AdminTransactionDetailView = ClientTransactionDetailView & Readonly<{
  clientName: string;
  verifications: readonly VerificationAdminView[];
}>;

/* El cliente filtra su propio historial con los mismos criterios que el admin,
   menos los que no son suyos (clientId va del token, no de la query). */
export type ClientTransactionFilters = PageRequest & Readonly<{
  clientIds: readonly string[];
  search?: string;
  rechargeStatus?: TransactionRechargeStatus;
  paymentStatus?: TransactionPaymentStatus;
  dateFrom?: Date;
  dateTo?: Date;
}>;

/* La lista del cliente por pagos, una sola y por fecha: lo que espera
   transferencia va suelto y lo demás, agrupado por la transferencia que lo cubre. */
export type ClientPaymentFilters = PageRequest & Readonly<{
  clientIds: readonly string[];
  search?: string;
  platform?: AdvertisingPlatform;
  /* Sobre la fecha que se ve en cada fila: la de la transferencia o, si la
     recarga espera una, la de la recarga. */
  dateFrom?: Date;
  dateTo?: Date;
}>;

/* Una fila: la transferencia y las recargas que cubre, o una recarga sola
   (la que espera transferencia, o una anulada que nunca la tuvo), sin
   paymentCode propio: su código, si lo tiene, va en la recarga. */
export type ClientPaymentGroupView = Readonly<{
  key: string;
  paymentCode: string | null;
  /* La fecha de la transferencia; en una recarga suelta, la de la recarga. */
  date: string;
  paymentStatus: TransactionPaymentStatus | null;
  totalAmount: number;
  recharges: readonly TransactionListItemView[];
  /* Para el detalle del pago: la transferencia que lo paga (null en una
     recarga suelta) y las facturas ya emitidas de sus recargas, por recarga. */
  receipt: Readonly<{ id: string; originalName: string }> | null;
  invoices: readonly Readonly<{ transactionId: string; invoiceNumber: string; documentUrl: string }>[];
}>;


export type AdminTransactionFilters = PageRequest & Readonly<{
  /* Recorte del gestor. Ausente = admin, sin limite. Nunca llega de la query:
     el controller lo toma del token. */
  managerId?: string;
  unassigned?: boolean;
  search?: string;
  clientId?: string;
  accountType?: AccountType;
  rechargeStatus?: TransactionRechargeStatus;
  paymentStatus?: TransactionPaymentStatus;
  dateFrom?: Date;
  dateTo?: Date;
}>;

/* Los totales describen el conjunto filtrado entero, no la pagina devuelta:
   un resumen que solo sumara la pagina contradiria al listado en cuanto
   hubiera mas de una. */
/* payments: transferencias distintas (sin las rechazadas) que pagan las
   recargas del filtro; unpaid: recargas sin transferencia, las «por pagar». */
export type TransactionTotals = Readonly<{ pautaAmount: number; totalAmount: number; payments: number; unpaid: number }>;
export type AdminTransactionPage = PageResult<TransactionListItemView> & Readonly<{ totals: TransactionTotals }>;

/* Una deuda pospago que el cliente puede pagar con una transferencia. */
export type PayablePaymentView = Readonly<{
  paymentId: string;
  transactionId: string;
  transactionCode: string;
  /* La sucursal de la recarga: con varias, la lista las mezcla. */
  clientId: string;
  clientName: string;
  status: TransactionPaymentStatus;
  expectedAmount: number;
  dueDate: string | null;
  createdAt: string;
}>;

export type VerificationScope = "ALL" | "REVIEW" | "APPROVED" | "REJECTED";

export type VerificationListItemView = Readonly<{
  id: string;
  /* El código del pago que se verifica. */
  code: string;
  payments: readonly VerificationPaymentView[];
  clientId: string;
  clientName: string;
  status: VerificationStatus;
  requestedPautaAmount: number;
  expectedTransferAmount: number;
  detectedTransferAmount: number | null;
  amountDifference: number | null;
  amountMatches: boolean | null;
  bank: string | null;
  bankReference: string | null;
  confidence: number | null;
  issues: readonly VerificationIssue[];
  receiptId: string;
  receiptContentUrl: string;
  receiptMimeType: string;
  decidedAt: string | null;
  decidedBy: string | null;
  /* Nombre del interno que tiene el caso. Con mas de un administrador, dos
     pueden abrir la misma verificacion y ver los dos «En revision» sin saber
     que el otro esta dentro; el dato existia y se tiraba al pintar. */
  decidedByName: string | null;
  reviewReason: string | null;
  createdAt: string;
}>;

export type VerificationFilters = PageRequest & Readonly<{
  managerId?: string;
  unassigned?: boolean;
  scope: VerificationScope;
  status?: VerificationStatus;
  search?: string;
  clientId?: string;
  bank?: string;
  dateFrom?: Date;
  dateTo?: Date;
}>;

/** Read-only boundary. Implementations must scope client detail by clientId in the database query. */
export interface Phase7QueryPort {
  getRechargeContext(clientId: string): Promise<RechargeContextView | null>;
  listPautasByClient(clientId: string): Promise<readonly PautaQueryView[]>;
  /* Las deudas pospago del cliente que se pueden pagar ahora (en crédito o
     vencidas), las vencidas primero y luego por fecha límite. */
  listPayablePaymentsByClients(clientIds: readonly string[]): Promise<readonly PayablePaymentView[]>;
  listTransactionsByClient(input: ClientTransactionFilters): Promise<PageResult<TransactionListItemView>>;
  listPaymentsByClient(input: ClientPaymentFilters): Promise<PageResult<ClientPaymentGroupView>>;
  findTransactionDetailByClient(input: Readonly<{ transactionId: string; clientIds: readonly string[] }>): Promise<ClientTransactionDetailView | null>;
  listTransactions(input: AdminTransactionFilters): Promise<AdminTransactionPage>;
  findTransactionDetail(transactionId: string, managerId?: string): Promise<AdminTransactionDetailView | null>;
  listVerifications(input: VerificationFilters): Promise<PageResult<VerificationListItemView>>;
}

export const PHASE7_QUERY_PORT = Symbol("PHASE7_QUERY_PORT");
