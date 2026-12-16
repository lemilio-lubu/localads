import { describe, expect, it } from "vitest";
import { addCompanyBranch, CompanyRequestError, convertToCompany, createAdminCompany, getAdminCompany, resetAdminCompanyPassword, updateAdminCompany } from "./admin-companies-api";
import type { SaveAdminClient } from "./admin-clients-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

const branch: SaveAdminClient = { name: "Norte", email: "norte@migo.ec", ruc: "1790012345001", address: "", phone: "", accountType: "PREPAGO", platforms: ["META"], creditDays: 0, creditLimit: 0 };

describe("empresas con varias sucursales", () => {
  it("crea la empresa con su acceso y sus sucursales", async () => {
    const api = spyApi(jsonResponse({ id: "e1", credentials: { username: "a@migo.ec", temporaryPassword: "T" } }));
    const created = await createAdminCompany({ name: "Migo", legalName: "Migo S.A.", accessEmail: "a@migo.ec", branches: [branch] });
    expect(created.credentials.temporaryPassword).toBe("T");
    expect(api.last()).toMatchObject({ url: "/api/v1/admin/companies", method: "POST" });
    expect(api.last().headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(api.last().body))).toEqual({ name: "Migo", legalName: "Migo S.A.", accessEmail: "a@migo.ec", branches: [branch] });
  });

  it("consulta, convierte, añade sucursal, edita y restablece la clave con su ruta", async () => {
    const api = spyApi(...Array.from({ length: 5 }, () => jsonResponse({ id: "e/1" })));
    await getAdminCompany("e/1");
    await convertToCompany({ clientId: "c1", name: "Migo", legalName: "Migo S.A." });
    await addCompanyBranch("e/1", branch);
    await updateAdminCompany("e/1", { name: "Migo Ec" });
    await resetAdminCompanyPassword("e/1");
    expect(api.requests().map((request) => `${request.method} ${request.url}`)).toEqual([
      "GET /api/v1/admin/companies/e%2F1",
      "POST /api/v1/admin/companies/from-client",
      "POST /api/v1/admin/companies/e%2F1/branches",
      "PATCH /api/v1/admin/companies/e%2F1",
      "POST /api/v1/admin/companies/e%2F1/password-reset",
    ]);
    expect(api.requests()[0]!.cache).toBe("no-store");
    expect(JSON.parse(String(api.requests()[1]!.body))).toEqual({ clientId: "c1", name: "Migo", legalName: "Migo S.A." });
    expect(JSON.parse(String(api.requests()[3]!.body))).toEqual({ name: "Migo Ec" });
  });

  it("un choque en el alta dice la sucursal y el campo", async () => {
    spyApi(jsonResponse({ message: "El RUC ya existe", details: { branch: 1, field: "ruc" } }, 409));
    const error = await createAdminCompany({ name: "Migo", legalName: "Migo S.A.", accessEmail: "a@migo.ec", branches: [branch] }).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(CompanyRequestError);
    expect((error as CompanyRequestError).message).toBe("El RUC ya existe");
    expect((error as CompanyRequestError).details).toEqual({ branch: 1, field: "ruc" });
  });

  it("sin detalles, o con detalles nulos, el error no los inventa", async () => {
    spyApi(jsonResponse({ message: "No existe" }, 404), jsonResponse({ message: "x", details: null }, 400), new Response("", { status: 500 }));
    await expect(getAdminCompany("e1")).rejects.toMatchObject({ message: "No existe", details: null });
    await expect(getAdminCompany("e1")).rejects.toMatchObject({ details: null });
    await expect(getAdminCompany("e1")).rejects.toMatchObject({ message: "No fue posible completar la operación", details: null });
  });
});
