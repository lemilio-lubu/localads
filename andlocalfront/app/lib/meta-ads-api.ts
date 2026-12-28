import { apiErrorMessage } from "./api-error";
import { authenticatedFetch } from "./auth-api";

/* Integración con Meta Ads, solo para el admin. El backend nunca devuelve el
   token: aquí llega el resultado de comprobarlo. */
export type MetaStatus = {
  connector: "graph" | "simulado" | "desactivado";
  flags: { read: boolean; spendPosting: boolean; alerts: boolean };
  graphVersion: string | null;
  businessId: string | null;
  connection: {
    status: "CONNECTED" | "ERROR" | "DISABLED";
    checkedAt: string;
    identity: { systemUserId: string; name: string | null } | null;
    error: { kind: string; providerCode: number | null; message: string } | null;
  };
};

export type MetaAccount = {
  id: string;
  externalAccountId: string;
  /* Nulos en una cuenta que Meta no deja leer: se muestran como ausentes. */
  name: string | null;
  currency: string | null;
  timezone: string | null;
  platformStatus: string | null;
  accessStatus: "ACCESSIBLE" | "NOT_ACCESSIBLE";
  source: "DISCOVERY" | "IMPORT";
  lastVerifiedAt: string | null;
  lastAccessError: string | null;
  assignment: "NO_ASIGNADA" | "ANALYTICS_ONLY" | "BILLING_ACTIVE";
  binding: { id: string; status: string; clientId: string; clientName: string; pautaId: string; effectiveFrom: string } | null;
  /* Pautas en las que el cliente escribió este id. */
  suggestions: { clientId: string; clientName: string; pautaId: string }[];
};

export type BindablePauta = { pautaId: string; clientId: string; clientName: string; companyName: string | null; status: string };

export type MetaCatalog = {
  accounts: MetaAccount[];
  bindablePautas: BindablePauta[];
  summary: { total: number; accessible: number; notAccessible: number; unassigned: number; analyticsOnly: number; billingActive: number; lastVerifiedAt: string | null };
};

export type DiscoverResult = { listed: number; created: number; updated: number; noLongerAccessible: number };
export type ImportRow = { input: string; externalAccountId: string | null; outcome: "IMPORTED" | "NOT_ACCESSIBLE" | "INVALID_ID" | "ERROR"; message?: string };
export type BindingRequest = { externalMetaAccountId: string; clientId: string; pautaId: string };
export type BindingWarning = "CURRENCY_NOT_SUPPORTED" | "EXTERNAL_ID_MISMATCH";
export type BindingRow = BindingRequest & { index: number; outcome: "CREATED" | "UNCHANGED" | "CONFLICT" | "ERROR"; code?: string; message?: string; warnings: BindingWarning[] };
export type BindingBatch = { results: BindingRow[]; summary: { created: number; unchanged: number; conflicts: number; errors: number } };

/* Los topes por petición del backend. */
export const MAX_IMPORT_IDS = 200;
export const MAX_BINDINGS_PER_BATCH = 100;
/* La única moneda con la que se podrá descontar consumo. */
export const BILLING_CURRENCY = "USD";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authenticatedFetch(`/api/v1/integrations/meta${path}`, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => null) as T | null;
  if (!response.ok) throw new Error(apiErrorMessage(response, payload, "No fue posible completar la operación"));
  return payload as T;
}

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const getMetaStatus = () => request<MetaStatus>("/status");
export const getMetaAccounts = () => request<MetaCatalog>("/accounts");
export const discoverMetaAccounts = () => request<DiscoverResult>("/discover", { method: "POST" });
export const importMetaAccounts = (ids: readonly string[]) => request<{ results: ImportRow[] }>("/accounts/import", post({ ids }));
export const bindMetaAccounts = (bindings: readonly BindingRequest[]) => request<BindingBatch>("/bindings/bulk", post({ bindings }));

/* Ids pegados a mano o copiados de un CSV. Si la línea trae algún act_, solo
   cuentan esos: los demás números de la fila son otra cosa (orden, teléfono).
   Sin act_, vale cualquier número de 6 cifras o más. */
export function parseAccountIds(text: string): { ids: string[]; unreadLines: number } {
  const ids = new Set<string>();
  let unreadLines = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(/[\s,;]+/).map((part) => part.replace(/^["']+|["']+$/g, ""));
    const prefixed = parts.filter((part) => /^act_\d{1,20}$/.test(part));
    const found = prefixed.length ? prefixed : parts.filter((part) => /^\d{6,20}$/.test(part)).map((part) => `act_${part}`);
    if (found.length) found.forEach((id) => ids.add(id)); else unreadLines += 1;
  }
  return { ids: [...ids], unreadLines };
}

export type AccountGroup = "unassigned" | "bound" | "unreachable";

/* Sin acceso pesa más que vinculada: es lo que alguien tiene que arreglar. */
export function accountGroup(account: MetaAccount): AccountGroup {
  if (account.accessStatus !== "ACCESSIBLE") return "unreachable";
  return account.binding ? "bound" : "unassigned";
}

/* Con dos pautas que dicen ser la misma cuenta no se sugiere ninguna: elegir
   una sería adivinar el cliente. */
export function suggestedPauta(account: MetaAccount, pautas: readonly BindablePauta[]): BindablePauta | null {
  if (account.suggestions.length !== 1) return null;
  return pautas.find((pauta) => pauta.pautaId === account.suggestions[0]!.pautaId) ?? null;
}

export const pautaLabel = (pauta: BindablePauta) =>
  `${pauta.clientName}${pauta.companyName ? ` · ${pauta.companyName}` : ""}${pauta.status === "SUSPENDED" ? " (suspendida)" : ""}`;

const platformStatuses: Record<string, string> = {
  ACTIVE: "activa", ANY_ACTIVE: "activa", DISABLED: "deshabilitada", UNSETTLED: "pago pendiente", PENDING_RISK_REVIEW: "en revisión",
  PENDING_SETTLEMENT: "pago en proceso", IN_GRACE_PERIOD: "en gracia", PENDING_CLOSURE: "por cerrarse", CLOSED: "cerrada", ANY_CLOSED: "cerrada",
};
export const platformStatusLabel = (status: string | null) => status === null ? "sin datos" : platformStatuses[status] ?? "desconocido";
