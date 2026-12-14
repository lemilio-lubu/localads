import { describe, expect, it } from "vitest";
import { createAdminClient, deactivateAdminClient, getAdminClientDetail, getAdminClients, getCreditTermOptions, resetAdminClientPassword, updateAdminClient, type SaveAdminClient } from "./admin-clients-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

const input: SaveAdminClient = { name: "Migo", email: "pagos@migo.ec", ruc: "1790012345001", address: "", phone: "", accountType: "POSTPAGO", platforms: ["META"], creditDays: 30, creditLimit: 1000 };

describe("clientes del portal administrativo", () => {
  it("lista los clientes sin caché y con el token", async () => {
    const api = spyApi(jsonResponse([{ id: "c1" }]));
    expect(await getAdminClients()).toEqual([{ id: "c1" }]);
    expect(api.last()).toMatchObject({ url: "/api/v1/admin/clients", method: "GET", cache: "no-store", credentials: "include" });
    expect(api.last().headers.get("Authorization")).toBe("Bearer token-1");
  });

  it("los sin gestor se piden al servidor, no se filtran en el navegador", async () => {
    const api = spyApi(jsonResponse([]));
    await getAdminClients("unassigned");
    expect(api.last().url).toBe("/api/v1/admin/clients?owner=unassigned");
  });

  it("pide los plazos de crédito y la ficha con el id codificado", async () => {
    const api = spyApi(jsonResponse({ days: [15, 30] }), jsonResponse({ id: "c/1" }));
    expect(await getCreditTermOptions()).toEqual({ days: [15, 30] });
    await getAdminClientDetail("c/1");
    expect(api.requests().map((request) => request.url)).toEqual(["/api/v1/admin/clients/credit-terms", "/api/v1/admin/clients/c%2F1"]);
  });

  it("crea, edita, restablece la clave y da de baja con su método y cuerpo", async () => {
    const api = spyApi(jsonResponse({ id: "c1", credentials: { username: "pagos@migo.ec", temporaryPassword: "T" } }), jsonResponse({ id: "c1" }), jsonResponse({ id: "c1" }), jsonResponse({ id: "c1" }));
    expect((await createAdminClient(input)).credentials.temporaryPassword).toBe("T");
    await updateAdminClient("c1", { status: "INACTIVE", expectedPlatformsVersion: 3 });
    await resetAdminClientPassword("c1");
    await deactivateAdminClient("c1");
    const [create, update, reset, remove] = api.requests();
    expect(create).toMatchObject({ url: "/api/v1/admin/clients", method: "POST" });
    expect(create!.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(create!.body))).toEqual(input);
    expect(update).toMatchObject({ url: "/api/v1/admin/clients/c1", method: "PATCH" });
    expect(JSON.parse(String(update!.body))).toEqual({ status: "INACTIVE", expectedPlatformsVersion: 3 });
    expect(reset).toMatchObject({ url: "/api/v1/admin/clients/c1/password-reset", method: "POST" });
    expect(remove).toMatchObject({ url: "/api/v1/admin/clients/c1", method: "DELETE" });
  });

  it("un error trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "El RUC ya existe" }, 409), new Response("caído", { status: 503 }));
    await expect(createAdminClient(input)).rejects.toThrow("El RUC ya existe");
    await expect(getAdminClients()).rejects.toThrow("No fue posible completar la operación");
  });
});
