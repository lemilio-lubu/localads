import { normalizeMetaAccountId } from "./meta-account-id";

/* Reglas para vincular una cuenta Meta con la pauta de un cliente (ARD-002
   §7.2 paso 4). Función pura: la base de datos añade su propia red (índices
   parciales y trigger) por si dos peticiones llegan a la vez. */

export type BindingRequest = Readonly<{ externalMetaAccountId: string; clientId: string; pautaId: string }>;
export type CatalogAccountSnapshot = Readonly<{ id: string; externalAccountId: string; accessStatus: string; currency: string | null }>;
export type PautaSnapshot = Readonly<{ id: string; clientId: string; platform: string; status: string; externalAccountId: string | null }>;
export type OpenBinding = Readonly<{ id: string; metaAdAccountId: string; pautaId: string; clientId: string; status: string }>;

export type BindingContext = Readonly<{
  request: BindingRequest;
  account: CatalogAccountSnapshot | null;
  pauta: PautaSnapshot | null;
  openOfAccount: OpenBinding | null;
  openOfPauta: OpenBinding | null;
}>;

/* Avisos que no impiden vincular para analítica:
   - CURRENCY_NOT_SUPPORTED: la activación financiera quedará bloqueada hasta
     definir la conversión (AC-14).
   - EXTERNAL_ID_MISMATCH: el cliente había escrito otra cuenta en su pauta. */
export type BindingWarning = "CURRENCY_NOT_SUPPORTED" | "EXTERNAL_ID_MISMATCH";

export type BindingRejection =
  | "INVALID_ACCOUNT_ID" | "ACCOUNT_NOT_IN_CATALOG" | "PAUTA_NOT_FOUND"
  | "ACCOUNT_NOT_ACCESSIBLE" | "PAUTA_NOT_OF_CLIENT" | "PAUTA_NOT_META" | "PAUTA_NOT_ACTIVE"
  | "ACCOUNT_ALREADY_BOUND" | "PAUTA_ALREADY_BOUND";

export type BindingDecision =
  | Readonly<{ outcome: "CREATE"; warnings: BindingWarning[] }>
  | Readonly<{ outcome: "UNCHANGED"; binding: OpenBinding }>
  | Readonly<{ outcome: "ERROR" | "CONFLICT"; code: BindingRejection; message: string }>;

export const SUPPORTED_CURRENCY = "USD";
/* Una pauta suspendida (por ejemplo, por mora) sigue gastando en Meta: se
   puede vincular. Pendiente de activar o dada de baja, no. */
export const BINDABLE_PAUTA_STATUSES: readonly string[] = ["ACTIVE", "SUSPENDED"];

const MESSAGES: Readonly<Record<BindingRejection, string>> = {
  INVALID_ACCOUNT_ID: "El id no es de una cuenta publicitaria de Meta (act_ seguido de dígitos)",
  ACCOUNT_NOT_IN_CATALOG: "La cuenta no está en el catálogo: descúbrela o impórtala primero",
  PAUTA_NOT_FOUND: "La pauta no existe",
  ACCOUNT_NOT_ACCESSIBLE: "Meta no deja leer esta cuenta con el usuario del sistema: asígnala en el Business Portfolio y vuelve a descubrir",
  PAUTA_NOT_OF_CLIENT: "La pauta no pertenece a ese cliente",
  PAUTA_NOT_META: "La pauta no es de Meta",
  PAUTA_NOT_ACTIVE: "La pauta no está activa",
  ACCOUNT_ALREADY_BOUND: "La cuenta ya está vinculada a otra pauta: cierra ese vínculo antes de reasignarla",
  PAUTA_ALREADY_BOUND: "La pauta ya está vinculada a otra cuenta de Meta",
};

export function rejection(outcome: "ERROR" | "CONFLICT", code: BindingRejection): BindingDecision {
  return { outcome, code, message: MESSAGES[code] };
}

export function decideBinding({ request, account, pauta, openOfAccount, openOfPauta }: BindingContext): BindingDecision {
  const externalId = normalizeMetaAccountId(request.externalMetaAccountId);
  if (!externalId) return rejection("ERROR", "INVALID_ACCOUNT_ID");
  if (!account) return rejection("ERROR", "ACCOUNT_NOT_IN_CATALOG");
  if (!pauta) return rejection("ERROR", "PAUTA_NOT_FOUND");
  /* Nunca se infiere el cliente: la pauta tiene que ser del cliente pedido. */
  if (pauta.clientId !== request.clientId) return rejection("CONFLICT", "PAUTA_NOT_OF_CLIENT");
  if (openOfAccount && openOfAccount.pautaId === pauta.id) return { outcome: "UNCHANGED", binding: openOfAccount };
  if (account.accessStatus !== "ACCESSIBLE") return rejection("CONFLICT", "ACCOUNT_NOT_ACCESSIBLE");
  if (pauta.platform !== "META") return rejection("CONFLICT", "PAUTA_NOT_META");
  if (!BINDABLE_PAUTA_STATUSES.includes(pauta.status)) return rejection("CONFLICT", "PAUTA_NOT_ACTIVE");
  if (openOfAccount) return rejection("CONFLICT", "ACCOUNT_ALREADY_BOUND");
  if (openOfPauta) return rejection("CONFLICT", "PAUTA_ALREADY_BOUND");

  const warnings: BindingWarning[] = [];
  if (account.currency !== SUPPORTED_CURRENCY) warnings.push("CURRENCY_NOT_SUPPORTED");
  const typedByClient = pauta.externalAccountId ? normalizeMetaAccountId(pauta.externalAccountId) : null;
  if (pauta.externalAccountId && typedByClient !== account.externalAccountId) warnings.push("EXTERNAL_ID_MISMATCH");
  return { outcome: "CREATE", warnings };
}
