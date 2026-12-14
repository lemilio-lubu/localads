import { apiErrorMessage } from "./api-error";
import { authenticatedFetch, homeFor, type AuthUser } from "./auth-api";
import { apiDayRange } from "./date-range";

export type RechargePlatform = "META" | "GOOGLE" | "TIKTOK";
export type AccountMode = "prepago" | "flex";

export type PautaResponse = { id: string; platform: RechargePlatform; externalAccountId: string | null; status: "PENDING_ACTIVATION" | "ACTIVE" | "INACTIVE" | "SUSPENDED"; currentBalance: number; pendingAmount: number; activatedAt: string | null; lastRechargeAt: string | null };
export type WalletResponse = { balanceTotal: number; pendingTotal: number; pautas: PautaResponse[] };
/* code es el de la recarga («REC-…», o «TX-<uuid>» en las antiguas) y solo lo usa el equipo;
   paymentCode, el del pago que la cubre: el que ve el cliente y le pasa al admin. */
export type TransactionListItem = { pausedDetails?: number; id: string; code: string; paymentCode: string | null; paymentRecharges?: number; clientId: string; clientName: string; accountId: string; accountTypeSnapshot: "PREPAGO" | "POSTPAGO"; rechargeStatus: string; paymentStatus: string | null; pautaAmount: number; totalAmount: number; platforms: RechargePlatform[]; dueDate: string | null; createdAt: string };
export type TransactionDetail = { version?: number; pausedAt?: string | null; pautaStatus?: PautaResponse["status"]; id: string; pautaId: string; platform: RechargePlatform; externalAccountId: string | null; requestedAmount: number; isdAmount: number; agencyFeeAmount: number; vatBaseAmount: number; vatAmount: number; totalAmount: number; effectiveRechargeAmount: number | null; status: string; effectiveRechargeDate: string | null; completedAt: string | null };
export type ClientTransactionDetail = { id: string; code: string; clientId: string; accountId: string; accountTypeSnapshot: "PREPAGO" | "POSTPAGO"; creditDaysSnapshot: number | null; rechargeStatus: string; pautaAmount: number; isdAmount: number; agencyFeeAmount: number; vatBaseAmount: number; vatAmount: number; totalAmount: number; isdRate: number; agencyFeeRate: number; vatRate: number; completedAt: string | null; createdAt: string; details: TransactionDetail[]; payment: null | { id: string; status: string; expectedAmount: number; confirmedAmount: number | null; dueDate: string | null; confirmedAt: string | null; createdAt: string; receipts: Array<{ id: string; code: string; originalName: string; mimeType: string; size: number; url: string; status: string; createdAt: string }> }; verification: null | { status: string; reviewReason: string | null; updatedAt: string }; invoice: null | { id: string; invoiceNumber: string; status: string; issuedAt: string; pautaSubtotal: number; isdAmount: number; agencyFeeAmount: number; vatBaseAmount: number; vatAmount: number; totalAmount: number; documentUrl: string | null; fiscalNumber?: string | null } };
export type PageResponse<T> = { items: T[]; page: number; pageSize: number; totalItems: number; totalPages: number };
export type CreatedTransaction = { id: string; code: string; clientId: string; accountId: string; accountTypeSnapshot: "PREPAGO" | "POSTPAGO"; status: string; createdAt: string; totals: { pautaAmount: number; isdAmount: number; agencyCommissionAmount: number; vatBaseAmount: number; vatAmount: number; totalAmount: number }; details: Array<{ id: string; pautaId: string; platform: RechargePlatform; requestedAmount: number; totalAmount: number; status: string }>; payment: { id: string; status: string; expectedAmount: number; dueDate: string | null }; receipt?: { id: string; code: string; originalName: string; status?: string } };
export type ActivationRequest = { reviewedByName?: string | null; clientName?: string | null; clientRuc?: string | null; kind?: "ACTIVATION" | "REACTIVATION"; id: string; clientId: string; platform: RechargePlatform; requesterName: string; externalAccountId: string; phone: string; firstRechargeAmount: number; status: "PENDING" | "IN_REVIEW" | "APPROVED" | "REJECTED"; rejectionReason: string | null; pautaId: string | null; createdAt: string; updatedAt: string };
export type RechargeLineInput = { pautaId: string; platform: RechargePlatform; amount: number };
export type RechargeContext = {
  account: { id: string; type: "PREPAGO" | "POSTPAGO"; creditDays: number; creditLimit: number; creditUsed: number; creditAvailable: number };
  rates: { isd: number; agencyFee: number; vat: number };
  pautas: PautaResponse[];
};

const apiUrl = "/api/v1";
const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api/v1").origin;
export const transactionsRealtimeUrl = process.env.NEXT_PUBLIC_WS_URL ?? `${apiOrigin}/transactions`;

/* Una sucursal del cliente (multicuenta). El filtro del portal elige una o
   ninguna («Todas las sucursales»); el servidor limita igualmente a las suyas. */
export type Branch = { clientId: string; accountId: string; accountType: "PREPAGO" | "POSTPAGO"; name: string; company: string | null };
/* `?clientId=` en las consultas /me: sin él, el servidor responde con todas
   las sucursales (listas) o con la de siempre (lo que es de una sola). */
const forBranch = (clientId?: string, joiner = "?") => clientId ? `${joiner}clientId=${encodeURIComponent(clientId)}` : "";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authenticatedFetch(`${apiUrl}${path}`, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => null) as T | { message?: string | string[] } | null;
  if (!response.ok) {
    throw new Error(apiErrorMessage(response, payload, "No fue posible completar la operación"));
  }
  return payload as T;
}

export const getMyBranches = () => api<Branch[]>("/me/branches");
export const getMyPautas = (clientId?: string) => api<PautaResponse[]>(`/me/pautas${forBranch(clientId)}`);

/* Dónde entra un cliente al iniciar sesión. Quien ya ha recargado alguna vez
   vuelve sobre todo a mirar su saldo: entra a «tus activos». Quien nunca lo
   ha hecho viene a recargar: entra a «recargar». Si las pautas no se pueden
   leer, «recargar», como antes: un fallo aquí no puede bloquear la entrada. */
export async function landingFor(user: AuthUser) {
  const home = homeFor(user);
  if (user.role !== "CLIENT" || user.mustChangePassword) return home;
  try {
    const pautas = await getMyPautas();
    return pautas.some((pauta) => pauta.lastRechargeAt) ? `${home}/activos` : home;
  } catch {
    return home;
  }
}
export const getRechargeContext = (clientId?: string) => api<RechargeContext>(`/me/recharge-context${forBranch(clientId)}`);
export function uploadPaymentReceipt(paymentId: string, receipt: File) {
  const body = new FormData();
  body.append("receipt", receipt);
  return api<UploadedReceipt>(`/payments/${encodeURIComponent(paymentId)}/receipts`, { method: "POST", body });
}
/* Una transferencia que paga varias recargas pospago a la vez. El campo
   paymentIds se repite una vez por pago, que es como lo lee el servidor. */
export function uploadGroupedPaymentReceipt(paymentIds: readonly string[], receipt: File) {
  const body = new FormData();
  body.append("receipt", receipt);
  for (const id of paymentIds) body.append("paymentIds", id);
  return api<UploadedReceipt>("/payment-receipts", { method: "POST", body });
}
/* La transferencia recién subida: code es el código del pago («TX-…»). */
export type UploadedReceipt = { id: string; code: string; originalName: string; status: string };

/* La transferencia más reciente de una recarga: si rechazaron una y el
   cliente subió otra, la nueva. De ella salen el código del pago y el archivo
   que se abre. Se elige por fecha y no por posición, porque el servidor las
   ordena de la más nueva a la más antigua. null mientras no hay ninguna. */
export function latestReceiptOf(transaction: Pick<ClientTransactionDetail, "payment">) {
  const receipts = transaction.payment?.receipts ?? [];
  return receipts.reduce<(typeof receipts)[number] | null>((newest, receipt) => !newest || receipt.createdAt > newest.createdAt ? receipt : newest, null);
}
/* Lo que el cliente pospago debe y puede pagar ahora: en crédito o vencido,
   sin comprobante en revisión. Vienen primero los vencidos. */
export type PayablePayment = { paymentId: string; transactionId: string; transactionCode: string; clientId: string; clientName: string; status: "IN_CREDIT" | "OVERDUE"; expectedAmount: number; dueDate: string | null; createdAt: string };
export const getMyPayablePayments = (clientId?: string) => api<PayablePayment[]>(`/me/payable-payments${forBranch(clientId)}`);
export const getMyWallet = (clientId?: string) => api<WalletResponse>(`/me/wallet${forBranch(clientId)}`);
export type MyTransactionFilters = { page?: number; limit?: number; search?: string; from?: string; to?: string; clientId?: string };
/* La lista del cliente por pagos, una sola y por fecha. Cada fila es una
   transferencia con las recargas que cubre, o una recarga suelta (la que
   espera transferencia, o una anulada): entonces paymentCode es null y el
   código, si lo tiene, va en la recarga. */
export type PaymentGroup = { key: string; paymentCode: string | null; date: string; paymentStatus: string | null; totalAmount: number; recharges: TransactionListItem[]; receipt: { id: string; originalName: string } | null; invoices: Array<{ transactionId: string; invoiceNumber: string; documentUrl: string }> };
export type MyPaymentFilters = MyTransactionFilters & { platform?: RechargePlatform };
export const getMyPayments = (filters: MyPaymentFilters = {}) => {
  const query = new URLSearchParams({ page: String(filters.page ?? 1), limit: String(filters.limit ?? 20) });
  if (filters.search) query.set("search", filters.search);
  if (filters.platform) query.set("platform", filters.platform);
  /* El día del filtro es el del cliente (Ecuador), no el de UTC: con la
     medianoche UTC se perdían las cinco últimas horas del día elegido. */
  const days = apiDayRange({ from: filters.from ?? "", to: filters.to ?? "" });
  if (days.from) query.set("from", days.from);
  if (days.to) query.set("to", days.to);
  if (filters.clientId) query.set("clientId", filters.clientId);
  return api<PageResponse<PaymentGroup>>(`/me/payments?${query.toString()}`);
};
export const getMyTransactionDetail = (transactionId: string) => api<ClientTransactionDetail>(`/me/transactions/${encodeURIComponent(transactionId)}`);

/* `idempotencyKey` la pone quien llama, una por intento (ver lib/idempotency):
   así un reintento tras perder la respuesta no crea una segunda recarga. */
export function createPrepaidTransaction(accountId: string, details: RechargeLineInput[], receipt: File, idempotencyKey: string) {
  const body = new FormData();
  body.append("accountId", accountId);
  body.append("details", JSON.stringify(details.map((detail) => ({ ...detail, amount: detail.amount.toFixed(2) }))));
  body.append("receipt", receipt);
  return api<CreatedTransaction>("/transactions/prepaid", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body });
}

export const createPostpaidTransaction = (accountId: string, details: RechargeLineInput[], idempotencyKey: string) => api<CreatedTransaction>("/transactions/postpaid", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey }, body: JSON.stringify({ accountId, details: details.map((detail) => ({ ...detail, amount: detail.amount.toFixed(2) })) }) });

export const createActivationRequest = (input: { accountId: string; platform: RechargePlatform; requesterName: string; externalAccountId: string; phone: string; firstRechargeAmount: number }) => api<ActivationRequest>("/campaign-activation-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, firstRechargeAmount: input.firstRechargeAmount.toFixed(2) }) });
export const getActivationRequests = (accountId: string) => api<ActivationRequest[]>(`/campaign-activation-requests?accountId=${encodeURIComponent(accountId)}`);
export function resolveApiAssetUrl(path: string) {
  /* Rutas de la API (el PDF de la factura, el contenido de un comprobante por
     su id): van con su prefijo /api/v1. */
  if (path.startsWith("/files/")) return `${apiUrl}${path}`;
  const resolved = new URL(path, apiOrigin);
  if (resolved.origin === apiOrigin) return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  return resolved.toString();
}
