import { ConnectorMode } from "../../application/ports/advertising-connector";

export const META_GRAPH_DEFAULT_BASE_URL = "https://graph.facebook.com";
const DEFAULT_TIMEOUT_MS = 15_000;

export type MetaGraphSettings = Readonly<{
  baseUrl: string;
  version: string;
  appId: string | null;
  businessId: string;
  systemUserId: string;
  accessToken: string;
  timeoutMs: number;
}>;

export type MetaFlags = Readonly<{ read: boolean; spendPosting: boolean; alerts: boolean }>;

export type MetaSyncSettings = Readonly<{
  intervalMinutes: number;
  backfillDays: number;
  forecastLookbackDays: number;
  alertThresholdDays: number;
}>;

export type MetaConfiguration = Readonly<{
  connector: ConnectorMode;
  flags: MetaFlags;
  graph: MetaGraphSettings | null;
  sync: MetaSyncSettings;
}>;

/**
 * Configuración de la integración con Meta (ARD-002 §5.3 y §16). Se valida
 * entera al arrancar: si algo falta, el mensaje lo dice todo de una vez.
 *
 * - META_READ_ENABLED / META_SPEND_POSTING_ENABLED / META_ALERTS_ENABLED:
 *   banderas independientes, apagadas por defecto. Débitos y alertas exigen
 *   la lectura activa.
 * - META_CONNECTOR=graph|simulado. Sin valor: graph en producción y simulado
 *   en desarrollo. El simulado no se admite en producción: daría consumo
 *   inventado a clientes reales.
 * - META_ACCESS_TOKEN_SECRET_REF dice dónde está el token, no el token. Hoy
 *   solo existe «env:NOMBRE» (una variable del backend); otro almacén de
 *   secretos se añade aquí sin tocar el resto.
 *
 * Ningún mensaje incluye el token.
 */
export function metaConfigurationFromEnv(env: NodeJS.ProcessEnv = process.env): MetaConfiguration {
  const problems: string[] = [];
  const text = (name: string) => env[name]?.trim() || null;
  const flag = (name: string) => {
    const value = text(name);
    if (value === null || value === "false") return false;
    if (value === "true") return true;
    problems.push(`${name} debe ser true o false`);
    return false;
  };
  const positiveInt = (name: string, fallback: number) => {
    const value = text(name);
    if (value === null) return fallback;
    if (!/^\d+$/.test(value) || Number(value) < 1 || !Number.isSafeInteger(Number(value))) {
      problems.push(`${name} debe ser un entero mayor que cero`);
      return fallback;
    }
    return Number(value);
  };
  const numericId = (name: string, mandatory: boolean) => {
    const value = text(name);
    if (!value) {
      if (mandatory) problems.push(`${name} es obligatorio`);
      return null;
    }
    if (!/^\d{1,25}$/.test(value)) problems.push(`${name} debe ser un id numérico de Meta`);
    return value;
  };

  const production = env.NODE_ENV === "production";
  const flags: MetaFlags = {
    read: flag("META_READ_ENABLED"),
    spendPosting: flag("META_SPEND_POSTING_ENABLED"),
    alerts: flag("META_ALERTS_ENABLED"),
  };
  if (!flags.read && flags.spendPosting) problems.push("META_SPEND_POSTING_ENABLED exige META_READ_ENABLED=true");
  if (!flags.read && flags.alerts) problems.push("META_ALERTS_ENABLED exige META_READ_ENABLED=true");

  const sync: MetaSyncSettings = {
    intervalMinutes: positiveInt("META_SYNC_INTERVAL_MINUTES", 30),
    backfillDays: positiveInt("META_BACKFILL_DAYS", 30),
    forecastLookbackDays: positiveInt("META_FORECAST_LOOKBACK_DAYS", 3),
    alertThresholdDays: positiveInt("META_ALERT_THRESHOLD_DAYS", 3),
  };

  let connector: ConnectorMode = "desactivado";
  if (flags.read) {
    const configured = text("META_CONNECTOR") ?? (production ? "graph" : "simulado");
    if (configured === "graph" || configured === "simulado") connector = configured;
    else problems.push(`META_CONNECTOR no reconocido: ${configured} (graph o simulado)`);
    if (connector === "simulado" && production) problems.push("META_CONNECTOR=simulado no se admite en producción");
  }

  let graph: MetaGraphSettings | null = null;
  if (connector === "graph") {
    const baseUrl = (text("META_GRAPH_BASE_URL") ?? META_GRAPH_DEFAULT_BASE_URL).replace(/\/+$/, "");
    if (!isAllowedBaseUrl(baseUrl)) problems.push("META_GRAPH_BASE_URL debe ser https (o http://localhost para el emulador)");
    const version = text("META_GRAPH_VERSION");
    if (!version) problems.push("META_GRAPH_VERSION es obligatorio (por ejemplo v23.0)");
    else if (!/^v\d{1,3}\.\d{1,3}$/.test(version)) problems.push("META_GRAPH_VERSION debe tener la forma vNN.N");
    const appId = numericId("META_APP_ID", false);
    const businessId = numericId("META_BUSINESS_ID", true);
    const systemUserId = numericId("META_SYSTEM_USER_ID", true);
    const accessToken = resolveSecret(env, text("META_ACCESS_TOKEN_SECRET_REF"), problems);
    const timeout = text("META_TIMEOUT_MS");
    if (timeout && (!/^\d+$/.test(timeout) || Number(timeout) < 1000)) problems.push("META_TIMEOUT_MS debe ser un entero de al menos 1000");
    graph = {
      baseUrl,
      version: version ?? "",
      appId,
      businessId: businessId ?? "",
      systemUserId: systemUserId ?? "",
      accessToken: accessToken ?? "",
      timeoutMs: timeout ? Number(timeout) : DEFAULT_TIMEOUT_MS,
    };
  }

  if (problems.length) throw new Error(`Configuración de Meta incompleta:\n- ${problems.join("\n- ")}`);
  return { connector, flags, graph, sync };
}

function resolveSecret(env: NodeJS.ProcessEnv, reference: string | null, problems: string[]): string | null {
  if (!reference) {
    problems.push("META_ACCESS_TOKEN_SECRET_REF es obligatorio (por ejemplo env:META_ACCESS_TOKEN)");
    return null;
  }
  const match = /^env:([A-Z][A-Z0-9_]*)$/.exec(reference);
  if (!match) {
    problems.push("META_ACCESS_TOKEN_SECRET_REF debe tener la forma env:NOMBRE_DE_VARIABLE");
    return null;
  }
  const value = env[match[1]]?.trim();
  if (!value) {
    problems.push(`META_ACCESS_TOKEN_SECRET_REF apunta a ${match[1]}, que está vacía`);
    return null;
  }
  return value;
}

function isAllowedBaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}
