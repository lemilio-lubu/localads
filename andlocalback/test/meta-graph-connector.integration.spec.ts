import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AdvertisingProviderError } from "../src/modules/advertising-integrations/application/ports/advertising-connector";
import { MetaGraphConnector } from "../src/modules/advertising-integrations/infrastructure/meta/meta-graph.connector";
import { FakeMetaGraph, startFakeMetaGraph } from "./support/fake-meta-graph-server";

const accounts = [
  { id: "act_111", name: "Cliente A", currency: "USD", timezone_name: "America/Guayaquil", account_status: 1 },
  { id: "act_222", name: "Cliente B", currency: "USD", timezone_name: "America/Guayaquil", account_status: 2 },
  { id: "act_333", name: "Cliente C", currency: "COP", timezone_name: "America/Bogota", account_status: 9 },
  { id: "act_90071992547409931", name: "Cliente D", currency: "USD", timezone_name: "America/Guayaquil", account_status: 999 },
];

async function failure(promise: Promise<unknown>): Promise<AdvertisingProviderError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AdvertisingProviderError) return error;
    throw error;
  }
  throw new Error("se esperaba un error");
}

describe("conector de la Graph API de Meta contra el emulador", () => {
  let graph: FakeMetaGraph;
  let connector: MetaGraphConnector;

  beforeAll(async () => {
    graph = await startFakeMetaGraph(accounts);
    connector = new MetaGraphConnector({
      baseUrl: graph.url, version: graph.version, appId: null, businessId: "2222",
      systemUserId: graph.systemUserId, accessToken: graph.token, timeoutMs: 2_000,
    });
  });

  afterAll(() => graph.close());

  beforeEach(() => {
    Object.assign(graph.state, { pageSize: 25, revoked: false, throttled: false, down: false, foreignNextLink: false, requests: [] });
  });

  it("comprueba la conexión con el usuario del sistema", async () => {
    expect(await connector.checkConnection()).toEqual({ systemUserId: graph.systemUserId, name: "Local ADS Sync" });
  });

  it("recorre todas las páginas de cuentas asignadas y las normaliza", async () => {
    graph.state.pageSize = 2;
    const listed = await connector.listAuthorizedAccounts();
    expect(listed).toEqual([
      { externalAccountId: "act_111", name: "Cliente A", currency: "USD", timezone: "America/Guayaquil", platformStatus: "ACTIVE" },
      { externalAccountId: "act_222", name: "Cliente B", currency: "USD", timezone: "America/Guayaquil", platformStatus: "DISABLED" },
      { externalAccountId: "act_333", name: "Cliente C", currency: "COP", timezone: "America/Bogota", platformStatus: "IN_GRACE_PERIOD" },
      { externalAccountId: "act_90071992547409931", name: "Cliente D", currency: "USD", timezone: "America/Guayaquil", platformStatus: "UNKNOWN" },
    ]);
    expect(graph.state.requests.filter((path) => path.includes("assigned_ad_accounts"))).toHaveLength(2);
  });

  it("el token viaja solo en la cabecera, nunca en la URL", async () => {
    graph.state.pageSize = 1;
    await connector.listAuthorizedAccounts();
    await connector.getAccount("act_111");
    expect(graph.state.requests.length).toBeGreaterThan(2);
    for (const path of graph.state.requests) {
      expect(path).not.toContain("access_token");
      expect(path).not.toContain(graph.token);
    }
  });

  it("lee una cuenta asignada por su id", async () => {
    expect(await connector.getAccount("act_111")).toMatchObject({ externalAccountId: "act_111", currency: "USD", platformStatus: "ACTIVE" });
  });

  it("una cuenta no asignada al usuario del sistema es NOT_ACCESSIBLE (AC-02)", async () => {
    const error = await failure(connector.getAccount("act_999"));
    expect(error).toMatchObject({ kind: "NOT_ACCESSIBLE", providerCode: 100, retryable: false });
  });

  it("no consulta un id que no es de cuenta publicitaria", async () => {
    const error = await failure(connector.getAccount("act_1/insights"));
    expect(error.kind).toBe("NOT_ACCESSIBLE");
    expect(graph.state.requests).toEqual([]);
  });

  it("un token revocado es AUTH y el mensaje no lleva el token (AC-17)", async () => {
    graph.state.revoked = true;
    const error = await failure(connector.checkConnection());
    expect(error).toMatchObject({ kind: "AUTH", providerCode: 190, retryable: false });
    expect(error.message).not.toContain(graph.token);
  });

  it("el límite de llamadas es RATE_LIMITED y se puede reintentar (AC-17)", async () => {
    graph.state.throttled = true;
    expect(await failure(connector.listAuthorizedAccounts())).toMatchObject({ kind: "RATE_LIMITED", providerCode: 17, retryable: true });
  });

  it("Meta caída es UNAVAILABLE y se puede reintentar", async () => {
    graph.state.down = true;
    expect(await failure(connector.getAccount("act_111"))).toMatchObject({ kind: "UNAVAILABLE", retryable: true });
  });

  it("no sigue un enlace de paginación a otro host", async () => {
    graph.state.pageSize = 1;
    graph.state.foreignNextLink = true;
    expect(await failure(connector.listAuthorizedAccounts())).toMatchObject({ kind: "INVALID_RESPONSE" });
  });

  it("una cuenta sin moneda o zona horaria es INVALID_RESPONSE, no un dato a medias", async () => {
    graph.state.accounts.push({ id: "act_444", name: "Sin moneda", currency: "", timezone_name: "America/Guayaquil", account_status: 1 });
    try {
      expect(await failure(connector.getAccount("act_444"))).toMatchObject({ kind: "INVALID_RESPONSE" });
    } finally {
      graph.state.accounts.pop();
    }
  });
});
