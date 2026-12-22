import { describe, expect, it } from "vitest";
import { BindingContext, decideBinding } from "./binding-policy";

const request = { externalMetaAccountId: "act_111", clientId: "cli_a", pautaId: "pauta_a" };
const base: BindingContext = {
  request,
  account: { id: "acc_1", externalAccountId: "act_111", accessStatus: "ACCESSIBLE", currency: "USD" },
  pauta: { id: "pauta_a", clientId: "cli_a", platform: "META", status: "ACTIVE", externalAccountId: null },
  openOfAccount: null,
  openOfPauta: null,
};

describe("decideBinding", () => {
  it("crea el vínculo cuando cuenta y pauta están libres y son compatibles", () => {
    expect(decideBinding(base)).toEqual({ outcome: "CREATE", warnings: [] });
  });

  it("acepta el id sin prefijo act_", () => {
    expect(decideBinding({ ...base, request: { ...request, externalMetaAccountId: "111" } }).outcome).toBe("CREATE");
  });

  it("repetir el mismo vínculo lo devuelve sin duplicarlo", () => {
    const open = { id: "b1", metaAdAccountId: "acc_1", pautaId: "pauta_a", clientId: "cli_a", status: "ANALYTICS_ONLY" };
    expect(decideBinding({ ...base, openOfAccount: open, openOfPauta: open })).toEqual({ outcome: "UNCHANGED", binding: open });
  });

  it.each([
    ["id inválido", { request: { ...request, externalMetaAccountId: "act_abc" } }, "ERROR", "INVALID_ACCOUNT_ID"],
    ["cuenta fuera del catálogo", { account: null }, "ERROR", "ACCOUNT_NOT_IN_CATALOG"],
    ["pauta inexistente", { pauta: null }, "ERROR", "PAUTA_NOT_FOUND"],
    ["cuenta no accesible (AC-02)", { account: { ...base.account!, accessStatus: "NOT_ACCESSIBLE" } }, "CONFLICT", "ACCOUNT_NOT_ACCESSIBLE"],
    ["pauta de otro cliente (AC-03)", { pauta: { ...base.pauta!, clientId: "cli_b" } }, "CONFLICT", "PAUTA_NOT_OF_CLIENT"],
    ["pauta de Google", { pauta: { ...base.pauta!, platform: "GOOGLE" } }, "CONFLICT", "PAUTA_NOT_META"],
    ["pauta pendiente de activar", { pauta: { ...base.pauta!, status: "PENDING_ACTIVATION" } }, "CONFLICT", "PAUTA_NOT_ACTIVE"],
    ["pauta dada de baja", { pauta: { ...base.pauta!, status: "INACTIVE" } }, "CONFLICT", "PAUTA_NOT_ACTIVE"],
    ["cuenta ya vinculada a otra pauta (AC-04)", { openOfAccount: { id: "b9", metaAdAccountId: "acc_1", pautaId: "pauta_b", clientId: "cli_b", status: "ANALYTICS_ONLY" } }, "CONFLICT", "ACCOUNT_ALREADY_BOUND"],
    ["pauta ya vinculada a otra cuenta", { openOfPauta: { id: "b8", metaAdAccountId: "acc_2", pautaId: "pauta_a", clientId: "cli_a", status: "ANALYTICS_ONLY" } }, "CONFLICT", "PAUTA_ALREADY_BOUND"],
  ] as const)("rechaza: %s", (_label, change, outcome, code) => {
    expect(decideBinding({ ...base, ...change } as BindingContext)).toMatchObject({ outcome, code, message: expect.any(String) });
  });

  it("una pauta suspendida se puede vincular para analítica", () => {
    expect(decideBinding({ ...base, pauta: { ...base.pauta!, status: "SUSPENDED" } }).outcome).toBe("CREATE");
  });

  it("avisa, sin bloquear, si la moneda no es USD: la activación financiera quedará bloqueada (AC-14)", () => {
    expect(decideBinding({ ...base, account: { ...base.account!, currency: "COP" } })).toEqual({ outcome: "CREATE", warnings: ["CURRENCY_NOT_SUPPORTED"] });
  });

  it("avisa si el cliente había escrito otra cuenta en su pauta, y no avisa si es la misma", () => {
    expect(decideBinding({ ...base, pauta: { ...base.pauta!, externalAccountId: "act_999" } })).toEqual({ outcome: "CREATE", warnings: ["EXTERNAL_ID_MISMATCH"] });
    expect(decideBinding({ ...base, pauta: { ...base.pauta!, externalAccountId: " 111 " } })).toEqual({ outcome: "CREATE", warnings: [] });
  });
});
