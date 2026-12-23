import { describe, expect, it } from "vitest";
import { metaConfigurationFromEnv } from "./meta-config";

const TOKEN = "EAAB-super-secret-token";
const graphEnv = {
  META_READ_ENABLED: "true",
  META_CONNECTOR: "graph",
  META_GRAPH_VERSION: "v23.0",
  META_APP_ID: "1111",
  META_BUSINESS_ID: "2222",
  META_SYSTEM_USER_ID: "3333",
  META_ACCESS_TOKEN_SECRET_REF: "env:META_ACCESS_TOKEN",
  META_ACCESS_TOKEN: TOKEN,
} as NodeJS.ProcessEnv;

describe("metaConfigurationFromEnv", () => {
  it("sin configurar está desactivada y con todas las banderas apagadas", () => {
    const config = metaConfigurationFromEnv({});
    expect(config).toMatchObject({ connector: "desactivado", graph: null, flags: { read: false, spendPosting: false, alerts: false } });
    expect(config.sync).toEqual({ intervalMinutes: 30, backfillDays: 30, forecastLookbackDays: 3, alertThresholdDays: 3 });
  });

  it("en desarrollo, con la lectura activa, usa el conector simulado", () => {
    expect(metaConfigurationFromEnv({ META_READ_ENABLED: "true" }).connector).toBe("simulado");
  });

  it("lee la configuración de Graph y resuelve el token por su referencia env:", () => {
    const config = metaConfigurationFromEnv(graphEnv);
    expect(config.connector).toBe("graph");
    expect(config.graph).toEqual({
      baseUrl: "https://graph.facebook.com", version: "v23.0", appId: "1111", businessId: "2222",
      systemUserId: "3333", accessToken: TOKEN, timeoutMs: 15_000,
    });
  });

  it("lee la configuración de sincronización del ARD", () => {
    const config = metaConfigurationFromEnv({ ...graphEnv, META_SYNC_INTERVAL_MINUTES: "15", META_BACKFILL_DAYS: "7", META_FORECAST_LOOKBACK_DAYS: "3", META_ALERT_THRESHOLD_DAYS: "2" });
    expect(config.sync).toEqual({ intervalMinutes: 15, backfillDays: 7, forecastLookbackDays: 3, alertThresholdDays: 2 });
  });

  it("enumera de una vez todo lo que falta de Graph", () => {
    expect(() => metaConfigurationFromEnv({ META_READ_ENABLED: "true", META_CONNECTOR: "graph" })).toThrow(
      /META_GRAPH_VERSION[\s\S]*META_BUSINESS_ID[\s\S]*META_SYSTEM_USER_ID[\s\S]*META_ACCESS_TOKEN_SECRET_REF/,
    );
  });

  it("rechaza una referencia al token vacía o de un almacén desconocido", () => {
    expect(() => metaConfigurationFromEnv({ ...graphEnv, META_ACCESS_TOKEN: "" })).toThrow(/META_ACCESS_TOKEN_SECRET_REF/);
    expect(() => metaConfigurationFromEnv({ ...graphEnv, META_ACCESS_TOKEN_SECRET_REF: "vault:meta" })).toThrow(/env:/);
  });

  it("nunca pone el token en un mensaje de error", () => {
    try {
      metaConfigurationFromEnv({ ...graphEnv, META_GRAPH_VERSION: "23" });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toMatch(/META_GRAPH_VERSION/);
      expect(String(error)).not.toContain(TOKEN);
    }
  });

  it("no admite el conector simulado en producción", () => {
    expect(() => metaConfigurationFromEnv({ NODE_ENV: "production", META_READ_ENABLED: "true", META_CONNECTOR: "simulado" })).toThrow(/simulado/);
    expect(() => metaConfigurationFromEnv({ NODE_ENV: "production", META_READ_ENABLED: "true" })).toThrow(/META_GRAPH_VERSION/);
  });

  it("no admite débitos ni alertas sin la lectura activa", () => {
    expect(() => metaConfigurationFromEnv({ META_SPEND_POSTING_ENABLED: "true" })).toThrow(/META_READ_ENABLED/);
    expect(() => metaConfigurationFromEnv({ META_ALERTS_ENABLED: "true" })).toThrow(/META_READ_ENABLED/);
  });

  it("rechaza banderas y números mal escritos", () => {
    expect(() => metaConfigurationFromEnv({ META_READ_ENABLED: "yes" })).toThrow(/META_READ_ENABLED/);
    expect(() => metaConfigurationFromEnv({ META_BACKFILL_DAYS: "0" })).toThrow(/META_BACKFILL_DAYS/);
    expect(() => metaConfigurationFromEnv({ ...graphEnv, META_GRAPH_BASE_URL: "http://graph.example.com" })).toThrow(/META_GRAPH_BASE_URL/);
  });

  it("acepta una URL de Graph en localhost para el emulador", () => {
    expect(metaConfigurationFromEnv({ ...graphEnv, META_GRAPH_BASE_URL: "http://127.0.0.1:4010/" }).graph?.baseUrl).toBe("http://127.0.0.1:4010");
  });
});
