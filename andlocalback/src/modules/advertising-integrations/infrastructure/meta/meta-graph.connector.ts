import {
  AdAccountPlatformStatus,
  AdvertisingConnector,
  AdvertisingProviderError,
  ConnectionIdentity,
  ExternalAdAccount,
} from "../../application/ports/advertising-connector";
import { normalizeMetaAccountId } from "../../domain/meta-account-id";
import { MetaGraphSettings } from "./meta-config";

const ACCOUNT_FIELDS = "id,account_id,name,currency,timezone_name,account_status";
const PAGE_LIMIT = 100;
/* Tope de páginas por listado: un portafolio real no se acerca, y evita un
   bucle si Meta devolviera siempre el mismo cursor. */
const MAX_PAGES = 200;

/* account_status de la referencia de Ad Account. */
const ACCOUNT_STATUS: Readonly<Record<number, AdAccountPlatformStatus>> = {
  1: "ACTIVE", 2: "DISABLED", 3: "UNSETTLED", 7: "PENDING_RISK_REVIEW", 8: "PENDING_SETTLEMENT",
  9: "IN_GRACE_PERIOD", 100: "PENDING_CLOSURE", 101: "CLOSED", 201: "ANY_ACTIVE", 202: "ANY_CLOSED",
};

/* Códigos de error de Graph según la referencia de Marketing API. */
const AUTH_CODES = new Set([102, 190]);
const RATE_CODES = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014]);
const ACCESS_CODES = new Set([10, 100, 200, 803]);
const TRANSIENT_CODES = new Set([1, 2]);

type GraphError = { error?: { code?: number; error_subcode?: number; message?: string } };
type GraphAccount = { id?: unknown; name?: unknown; currency?: unknown; timezone_name?: unknown; account_status?: unknown };
type GraphPage<T> = { data?: T[]; paging?: { next?: string } };

/**
 * Lector de la Marketing API con el token del usuario del sistema (ARD-002
 * §5-§6). Solo hace GET. El token va en la cabecera Authorization, nunca en
 * la URL (las URL terminan en logs), y ningún error lo incluye.
 */
export class MetaGraphConnector implements AdvertisingConnector {
  readonly mode = "graph" as const;
  private readonly root: URL;

  constructor(
    private readonly settings: MetaGraphSettings,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.root = new URL(`${settings.baseUrl.replace(/\/+$/, "")}/${settings.version}/`);
  }

  async checkConnection(): Promise<ConnectionIdentity> {
    const body = await this.get<{ id?: unknown; name?: unknown }>(this.url(this.settings.systemUserId, { fields: "id,name" }));
    if (typeof body.id !== "string") throw new AdvertisingProviderError("INVALID_RESPONSE", "Meta no devolvió el id del usuario del sistema");
    return { systemUserId: body.id, name: typeof body.name === "string" ? body.name : null };
  }

  async listAuthorizedAccounts(): Promise<ExternalAdAccount[]> {
    const accounts: ExternalAdAccount[] = [];
    let next: URL | null = this.url(`${this.settings.systemUserId}/assigned_ad_accounts`, { fields: ACCOUNT_FIELDS, limit: String(PAGE_LIMIT) });
    for (let page = 0; next; page += 1) {
      if (page >= MAX_PAGES) throw new AdvertisingProviderError("INVALID_RESPONSE", `Meta devolvió más de ${MAX_PAGES} páginas de cuentas`);
      const body: GraphPage<GraphAccount> = await this.get<GraphPage<GraphAccount>>(next);
      if (!Array.isArray(body.data)) throw new AdvertisingProviderError("INVALID_RESPONSE", "Meta devolvió una página de cuentas sin data");
      accounts.push(...body.data.map(toAccount));
      next = body.paging?.next ? this.followable(body.paging.next) : null;
    }
    return accounts;
  }

  async getAccount(externalAccountId: string): Promise<ExternalAdAccount> {
    const id = normalizeMetaAccountId(externalAccountId);
    if (!id) throw new AdvertisingProviderError("NOT_ACCESSIBLE", "El id no es de una cuenta publicitaria de Meta");
    return toAccount(await this.get<GraphAccount>(this.url(id, { fields: ACCOUNT_FIELDS })));
  }

  private url(path: string, query: Record<string, string>): URL {
    const url = new URL(path, this.root);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    return url;
  }

  /* Un enlace de paginación solo se sigue si apunta a la misma Graph API: si
     no, el token viajaría a otro host. */
  private followable(link: string): URL {
    let next: URL;
    try {
      next = new URL(link);
    } catch {
      throw new AdvertisingProviderError("INVALID_RESPONSE", "Meta devolvió un enlace de paginación inválido");
    }
    if (next.origin !== this.root.origin || !next.pathname.startsWith(this.root.pathname)) {
      throw new AdvertisingProviderError("INVALID_RESPONSE", "Meta devolvió un enlace de paginación a otro host");
    }
    next.searchParams.delete("access_token");
    return next;
  }

  private async get<T>(url: URL): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "GET",
        headers: { Authorization: `Bearer ${this.settings.accessToken}`, Accept: "application/json" },
        signal: AbortSignal.timeout(this.settings.timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error && error.name === "TimeoutError" ? "no respondió a tiempo" : "no se pudo conectar";
      throw new AdvertisingProviderError("UNAVAILABLE", `Meta ${reason}`);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (response.ok && body !== null) return body as T;
    throw errorFrom(response.status, body as GraphError | null);
  }
}

function errorFrom(status: number, body: GraphError | null): AdvertisingProviderError {
  const code = typeof body?.error?.code === "number" ? body.error.code : null;
  /* El mensaje de Meta describe el error sin datos de la credencial; se
     recorta por si acaso viniera largo. */
  const detail = (body?.error?.message ?? `HTTP ${status}`).slice(0, 300);
  if (code !== null && AUTH_CODES.has(code)) return new AdvertisingProviderError("AUTH", `Meta rechazó la credencial: ${detail}`, code);
  if (status === 429 || (code !== null && RATE_CODES.has(code))) return new AdvertisingProviderError("RATE_LIMITED", `Meta pidió esperar: ${detail}`, code);
  if (code !== null && (ACCESS_CODES.has(code) || (code >= 200 && code <= 299))) return new AdvertisingProviderError("NOT_ACCESSIBLE", `Meta no da acceso: ${detail}`, code);
  if (status >= 500 || (code !== null && TRANSIENT_CODES.has(code))) return new AdvertisingProviderError("UNAVAILABLE", `Meta no está disponible: ${detail}`, code);
  return new AdvertisingProviderError("INVALID_RESPONSE", `Meta respondió un error inesperado: ${detail}`, code);
}

function toAccount(node: GraphAccount): ExternalAdAccount {
  const id = typeof node.id === "string" ? normalizeMetaAccountId(node.id) : null;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  const currency = text(node.currency);
  const timezone = text(node.timezone_name);
  if (!id || !currency || !timezone) throw new AdvertisingProviderError("INVALID_RESPONSE", "Meta devolvió una cuenta sin id, moneda o zona horaria");
  return {
    externalAccountId: id,
    name: text(node.name) ?? id,
    currency: currency.toUpperCase(),
    timezone,
    platformStatus: (typeof node.account_status === "number" && ACCOUNT_STATUS[node.account_status]) || "UNKNOWN",
  };
}
