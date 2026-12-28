import { describe, expect, it } from "vitest";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";
import { metaAccount } from "../../test/fixtures-meta";
import { accountGroup, bindMetaAccounts, discoverMetaAccounts, getMetaAccounts, getMetaStatus, importMetaAccounts, parseAccountIds, pautaLabel, platformStatusLabel, suggestedPauta } from "./meta-ads-api";

describe("integración con Meta Ads", () => {
  it("cada operación con su método, su ruta y su cuerpo, sin caché", async () => {
    const api = spyApi(...Array.from({ length: 5 }, () => jsonResponse({})));
    await getMetaStatus();
    await getMetaAccounts();
    await discoverMetaAccounts();
    await importMetaAccounts(["act_1"]);
    await bindMetaAccounts([{ externalMetaAccountId: "act_1", clientId: "c1", pautaId: "p1" }]);
    const requests = api.requests();
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      "GET /api/v1/integrations/meta/status", "GET /api/v1/integrations/meta/accounts", "POST /api/v1/integrations/meta/discover",
      "POST /api/v1/integrations/meta/accounts/import", "POST /api/v1/integrations/meta/bindings/bulk",
    ]);
    expect(requests[0]!.cache).toBe("no-store");
    expect(JSON.parse(String(requests[3]!.body))).toEqual({ ids: ["act_1"] });
    expect(JSON.parse(String(requests[4]!.body))).toEqual({ bindings: [{ externalMetaAccountId: "act_1", clientId: "c1", pautaId: "p1" }] });
    expect(requests[4]!.headers.get("Content-Type")).toBe("application/json");
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "Meta no responde" }, 409), new Response("x", { status: 502 }));
    await expect(discoverMetaAccounts()).rejects.toThrow("Meta no responde");
    await expect(getMetaAccounts()).rejects.toThrow("No fue posible completar la operación");
  });
});

describe("leer ids pegados", () => {
  it("acepta uno por línea, comas o espacios, y quita los repetidos aunque cambie el prefijo", () => {
    expect(parseAccountIds("act_111111\n222222, 333333\nact_222222\n\n")).toEqual({ ids: ["act_111111", "act_222222", "act_333333"], unreadLines: 0 });
  });

  it("de un CSV toma la columna act_ y no otros números de la fila", () => {
    expect(parseAccountIds('n;nombre;id\n1;"Cliente A";"act_111111"\n2;Cliente B;act_222222')).toEqual({ ids: ["act_111111", "act_222222"], unreadLines: 1 });
  });

  it("cuenta las líneas en las que no reconoce ningún id", () => {
    expect(parseAccountIds("hola\nact_\n12")).toEqual({ ids: [], unreadLines: 3 });
  });
});

describe("cómo se presenta una cuenta", () => {
  it("el grupo sale del vínculo y del acceso: una vinculada sin acceso avisa del acceso", () => {
    const binding = { id: "b1", status: "ANALYTICS_ONLY", clientId: "c1", clientName: "Uno", pautaId: "p1", effectiveFrom: "2026-12-22T15:00:00.000Z" };
    expect(accountGroup(metaAccount())).toBe("unassigned");
    expect(accountGroup(metaAccount({ binding }))).toBe("bound");
    expect(accountGroup(metaAccount({ accessStatus: "NOT_ACCESSIBLE" }))).toBe("unreachable");
    expect(accountGroup(metaAccount({ accessStatus: "NOT_ACCESSIBLE", binding }))).toBe("unreachable");
  });

  it("solo sugiere cuando hay una única pauta posible y se puede vincular", () => {
    const pautas = [{ pautaId: "p1", clientId: "c1", clientName: "Uno", companyName: null, status: "ACTIVE" }, { pautaId: "p2", clientId: "c2", clientName: "Dos", companyName: "Grupo", status: "SUSPENDED" }];
    const suggestion = (id: string) => ({ clientId: `c${id}`, clientName: "x", pautaId: `p${id}` });
    expect(suggestedPauta(metaAccount({ suggestions: [suggestion("1")] }), pautas)?.pautaId).toBe("p1");
    expect(suggestedPauta(metaAccount({ suggestions: [suggestion("9")] }), pautas)).toBeNull();
    expect(suggestedPauta(metaAccount({ suggestions: [suggestion("1"), suggestion("2")] }), pautas)).toBeNull();
    expect(pautas.map(pautaLabel)).toEqual(["Uno", "Dos · Grupo (suspendida)"]);
  });

  it("traduce el estado en Meta; uno desconocido o ausente no se inventa", () => {
    expect(["ACTIVE", "UNSETTLED", "RARO", null].map(platformStatusLabel)).toEqual(["activa", "pago pendiente", "desconocido", "sin datos"]);
  });
});
