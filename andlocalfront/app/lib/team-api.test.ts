import { describe, expect, it } from "vitest";
import { accessLabel, assignClientManager, createTeamMember, getTeam, getTeamMember, resetTeamMemberMfa, resetTeamMemberPassword, updateTeamMember } from "./team-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

describe("caja de acceso", () => {
  it("la clave temporal pesa más que el doble factor", () => {
    expect(accessLabel({ mustChangePassword: true, mfaEnabled: true })).toBe("clave temporal");
    expect(accessLabel({ mustChangePassword: false, mfaEnabled: true })).toBe("doble factor");
    expect(accessLabel({ mustChangePassword: false, mfaEnabled: false })).toBe("sin doble factor");
  });
});

describe("equipo", () => {
  it("lista con los filtros que tengan valor, sin caché", async () => {
    const api = spyApi(jsonResponse([]), jsonResponse([]));
    await getTeam({ role: "GESTOR", status: "ACTIVE", search: "  ana " });
    await getTeam({ role: null, status: null, search: "  " });
    expect(api.requests().map((request) => request.url)).toEqual(["/api/v1/admin/team?role=GESTOR&status=ACTIVE&search=ana", "/api/v1/admin/team"]);
    expect(api.last().cache).toBe("no-store");
  });

  it("ficha, alta, edición, claves y doble factor con su método y cuerpo", async () => {
    const api = spyApi(...Array.from({ length: 6 }, () => jsonResponse({})));
    await getTeamMember("g1");
    await createTeamMember({ username: "g@and.ec", name: "Gestor", role: "GESTOR" });
    await updateTeamMember("g1", { status: "INACTIVE", reassignTo: "g2" });
    await resetTeamMemberPassword("g1");
    await resetTeamMemberMfa("g1");
    await assignClientManager("c1", null);
    const requests = api.requests();
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      "GET /api/v1/admin/team/g1", "POST /api/v1/admin/team", "PATCH /api/v1/admin/team/g1", "POST /api/v1/admin/team/g1/password-reset", "POST /api/v1/admin/team/g1/mfa-reset", "POST /api/v1/admin/clients/c1/manager",
    ]);
    expect(JSON.parse(String(requests[1]!.body))).toEqual({ username: "g@and.ec", name: "Gestor", role: "GESTOR" });
    expect(requests[1]!.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(requests[2]!.body))).toEqual({ status: "INACTIVE", reassignTo: "g2" });
    expect(JSON.parse(String(requests[5]!.body))).toEqual({ managerId: null });
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "Indica a dónde va su cartera" }, 400), new Response("", { status: 500 }));
    await expect(updateTeamMember("g1", { status: "INACTIVE" })).rejects.toThrow("Indica a dónde va su cartera");
    await expect(getTeam()).rejects.toThrow("No fue posible completar la operación");
  });
});
