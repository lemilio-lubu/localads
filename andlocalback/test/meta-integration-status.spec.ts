import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { ROLES_KEY } from "../src/modules/auth/auth.decorators";
import { AdvertisingConnector, AdvertisingProviderError } from "../src/modules/advertising-integrations/application/ports/advertising-connector";
import { GetMetaIntegrationStatus } from "../src/modules/advertising-integrations/application/use-cases/get-meta-integration-status";
import { DisabledAdvertisingConnector } from "../src/modules/advertising-integrations/infrastructure/meta/disabled.connector";
import { SimulatedMetaConnector } from "../src/modules/advertising-integrations/infrastructure/meta/simulated-meta.connector";
import { metaConfigurationFromEnv } from "../src/modules/advertising-integrations/infrastructure/meta/meta-config";
import { MetaIntegrationController } from "../src/modules/advertising-integrations/presentation/meta-integration.controller";
import { MetaCatalogRepository } from "../src/modules/advertising-integrations/application/ports/meta-catalog.repository";

const now = () => new Date("2026-12-19T15:00:00.000Z");
const simulatedConfig = metaConfigurationFromEnv({ META_READ_ENABLED: "true" });

describe("conector simulado de Meta", () => {
  const connector = new SimulatedMetaConnector();

  it("lista cuentas USD de los clientes demo, una sin asignar y una en otra moneda", async () => {
    const accounts = await connector.listAuthorizedAccounts();
    expect(accounts.length).toBeGreaterThanOrEqual(6);
    expect(new Set(accounts.map((account) => account.externalAccountId)).size).toBe(accounts.length);
    expect(accounts.every((account) => /^act_\d+$/.test(account.externalAccountId))).toBe(true);
    expect(accounts.some((account) => account.currency !== "USD")).toBe(true);
  });

  it("lee una cuenta listada y rechaza una que no está asignada (AC-02)", async () => {
    const [first] = await connector.listAuthorizedAccounts();
    expect(await connector.getAccount(first.externalAccountId)).toEqual(first);
    await expect(connector.getAccount("act_999")).rejects.toMatchObject({ kind: "NOT_ACCESSIBLE" });
  });
});

describe("estado de la integración con Meta", () => {
  it("apagada: informa DISABLED sin llamar a Meta", async () => {
    const status = await new GetMetaIntegrationStatus(new DisabledAdvertisingConnector(), metaConfigurationFromEnv({}), now).execute();
    expect(status).toEqual({
      connector: "desactivado",
      flags: { read: false, spendPosting: false, alerts: false },
      graphVersion: null,
      businessId: null,
      connection: { status: "DISABLED", checkedAt: "2026-12-19T15:00:00.000Z", identity: null, error: null },
      catalog: null,
    });
  });

  it("incluye el resumen del catálogo cuando lo tiene", async () => {
    const summary = { total: 3, accessible: 2, notAccessible: 1, unassigned: 1, analyticsOnly: 2, billingActive: 0, lastVerifiedAt: null };
    const catalog = { summary: () => Promise.resolve(summary) } as unknown as MetaCatalogRepository;
    const status = await new GetMetaIntegrationStatus(new SimulatedMetaConnector(), simulatedConfig, now, catalog).execute();
    expect(status.catalog).toEqual(summary);
  });

  it("con el simulado: conectado y con la identidad del usuario del sistema", async () => {
    const status = await new GetMetaIntegrationStatus(new SimulatedMetaConnector(), simulatedConfig, now).execute();
    expect(status.connection).toMatchObject({ status: "CONNECTED", identity: { systemUserId: expect.any(String) }, error: null });
    expect(status.connector).toBe("simulado");
  });

  it("si la credencial falla: ERROR con el motivo, sin el token", async () => {
    const token = "EAAB-secret";
    const failing: AdvertisingConnector = {
      mode: "graph",
      checkConnection: () => Promise.reject(new AdvertisingProviderError("AUTH", "Meta rechazó la credencial: Invalid OAuth access token", 190)),
      listAuthorizedAccounts: () => Promise.reject(new Error("no se usa")),
      getAccount: () => Promise.reject(new Error("no se usa")),
    };
    const config = metaConfigurationFromEnv({
      META_READ_ENABLED: "true", META_CONNECTOR: "graph", META_GRAPH_VERSION: "v23.0", META_BUSINESS_ID: "2222",
      META_SYSTEM_USER_ID: "3333", META_ACCESS_TOKEN_SECRET_REF: "env:T", T: token,
    });
    const status = await new GetMetaIntegrationStatus(failing, config, now).execute();
    expect(status).toMatchObject({
      connector: "graph", graphVersion: "v23.0", businessId: "2222",
      connection: { status: "ERROR", identity: null, error: { kind: "AUTH", providerCode: 190, message: expect.stringContaining("credencial") } },
    });
    expect(JSON.stringify(status)).not.toContain(token);
  });

  it("un fallo inesperado también es ERROR y no rompe el endpoint", async () => {
    const broken: AdvertisingConnector = { ...new SimulatedMetaConnector(), mode: "simulado", checkConnection: () => Promise.reject(new TypeError("boom")) } as AdvertisingConnector;
    const status = await new GetMetaIntegrationStatus(broken, simulatedConfig, now).execute();
    expect(status.connection).toMatchObject({ status: "ERROR", error: { kind: "UNAVAILABLE" } });
  });
});

describe("controlador de la integración con Meta", () => {
  it("todos los endpoints son solo para administradores", () => {
    const handlers = ["status", "discover", "import", "accounts", "bind"] as const;
    for (const handler of handlers) expect(Reflect.getMetadata(ROLES_KEY, MetaIntegrationController.prototype[handler]), handler).toEqual(["ADMIN"]);
  });
});
