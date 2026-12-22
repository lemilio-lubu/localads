/* Puerto de lectura de una plataforma publicitaria (ARD-002 §9). Solo lee:
   la integración nunca modifica presupuestos, pausa anuncios ni paga en Meta.
   Las métricas diarias se añaden con la ingesta (T4). */

export type ConnectorMode = "graph" | "simulado" | "desactivado";

/* account_status de Meta traducido; UNKNOWN para un código que no conocemos,
   en vez de suponer que la cuenta está activa. */
export type AdAccountPlatformStatus =
  | "ACTIVE" | "DISABLED" | "UNSETTLED" | "PENDING_RISK_REVIEW" | "PENDING_SETTLEMENT"
  | "IN_GRACE_PERIOD" | "PENDING_CLOSURE" | "CLOSED" | "ANY_ACTIVE" | "ANY_CLOSED" | "UNKNOWN";

export type ExternalAdAccount = Readonly<{
  /* act_<dígitos> */
  externalAccountId: string;
  name: string;
  /* ISO 4217 tal como la da Meta (USD). */
  currency: string;
  /* Zona IANA de la cuenta: define el «día» de su consumo. */
  timezone: string;
  platformStatus: AdAccountPlatformStatus;
}>;

export type ConnectionIdentity = Readonly<{ systemUserId: string; name: string | null }>;

/* Por qué falló una lectura, sin el token ni la respuesta cruda:
   - AUTH: token inválido, vencido o revocado (190).
   - NOT_ACCESSIBLE: la cuenta no existe o no está asignada al usuario del sistema.
   - RATE_LIMITED: Meta pide esperar (17, 613, 80004…).
   - UNAVAILABLE: red, tiempo agotado o error del servidor de Meta.
   - INVALID_RESPONSE: Meta respondió algo que no se puede interpretar.
   - DISABLED: la integración está apagada (META_READ_ENABLED). */
export type AdvertisingErrorKind = "AUTH" | "NOT_ACCESSIBLE" | "RATE_LIMITED" | "UNAVAILABLE" | "INVALID_RESPONSE" | "DISABLED";

export class AdvertisingProviderError extends Error {
  constructor(
    public readonly kind: AdvertisingErrorKind,
    message: string,
    public readonly providerCode: number | null = null,
  ) {
    super(message);
    this.name = "AdvertisingProviderError";
  }

  get retryable(): boolean {
    return this.kind === "RATE_LIMITED" || this.kind === "UNAVAILABLE";
  }
}

export interface AdvertisingConnector {
  readonly mode: ConnectorMode;
  /* Comprueba que la credencial sirve y devuelve a quién pertenece. */
  checkConnection(): Promise<ConnectionIdentity>;
  /* Todas las cuentas asignadas a la integración, recorriendo todas las páginas. */
  listAuthorizedAccounts(): Promise<ExternalAdAccount[]>;
  /* Lee una cuenta con la credencial operativa: NOT_ACCESSIBLE si no está asignada. */
  getAccount(externalAccountId: string): Promise<ExternalAdAccount>;
}

export const ADVERTISING_CONNECTOR = Symbol("ADVERTISING_CONNECTOR");
