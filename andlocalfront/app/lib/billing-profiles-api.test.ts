import { describe, expect, it } from "vitest";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";
import { addBillingProfile, archiveBillingProfile, billingChoices, defaultBillingChoice, getBillingBook, setDefaultBillingProfile, updateBillingProfile, type BillingBook } from "./billing-profiles-api";

const profile = { id: "p1", ruc: "1791122334001", name: "Inversiones Duarte", email: "contabilidad@duarte.ec", address: "Av. Amazonas N35-17", phone: "0991234567", isDefault: true };
const book: BillingBook = { ownData: { name: "Bogati S.A.", idNumber: "1790011674001", email: "facturacion@bogati.ec", address: null, phone: null, branch: "Bogati Norte" }, branchEmails: [], profiles: [profile], defaultProfileId: "p1" };
const input = { ruc: "1791122334001", name: "Inversiones Duarte", email: "contabilidad@duarte.ec" };

describe("libreta de datos de facturación", () => {
  it("cada operación va a su ruta con la sucursal, su método y su cuerpo", async () => {
    const api = spyApi(jsonResponse(book), jsonResponse(profile, 201), jsonResponse(profile), new Response(null, { status: 204 }), new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    expect(await getBillingBook("c 1")).toEqual(book);
    expect(await addBillingProfile("c1", input, true)).toEqual(profile);
    await updateBillingProfile("c1", "p/1", input);
    expect(await archiveBillingProfile("c1", "p1")).toBeNull();
    await setDefaultBillingProfile("c1", "p1");
    await setDefaultBillingProfile("c1", "own");
    const [get, add, update, archive, setProfile, setOwn] = api.requests();
    expect(get).toMatchObject({ url: "/api/v1/me/billing-profiles?clientId=c%201", method: "GET", cache: "no-store" });
    expect(add).toMatchObject({ url: "/api/v1/me/billing-profiles?clientId=c1", method: "POST", body: JSON.stringify({ ...input, makeDefault: true }) });
    expect(add!.headers.get("Content-Type")).toBe("application/json");
    expect(update).toMatchObject({ url: "/api/v1/me/billing-profiles/p%2F1?clientId=c1", method: "PATCH", body: JSON.stringify(input) });
    expect(archive).toMatchObject({ url: "/api/v1/me/billing-profiles/p1?clientId=c1", method: "DELETE" });
    expect(setProfile).toMatchObject({ url: "/api/v1/me/billing-profiles/default?clientId=c1", method: "PUT", body: JSON.stringify({ profileId: "p1" }) });
    expect(setOwn!.body).toBe(JSON.stringify({ profileId: null }));
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "Ya tienes guardados estos datos" }, 409), new Response("", { status: 500 }));
    await expect(addBillingProfile("c1", input, false)).rejects.toThrow("Ya tienes guardados estos datos");
    await expect(getBillingBook("c1")).rejects.toThrow("No pudimos cargar tus datos de facturación");
  });

  it("las opciones empiezan por tus datos y marcan la que se usa siempre", () => {
    expect(billingChoices(book)).toEqual([
      { id: "own", name: "Bogati S.A.", ruc: "1790011674001", email: "facturacion@bogati.ec", address: null, phone: null, own: true, isDefault: false },
      { id: "p1", name: "Inversiones Duarte", ruc: "1791122334001", email: "contabilidad@duarte.ec", address: "Av. Amazonas N35-17", phone: "0991234567", own: false, isDefault: true },
    ]);
    expect(defaultBillingChoice(book)).toBe("p1");
    expect(defaultBillingChoice({ ...book, defaultProfileId: null })).toBe("own");
    expect(billingChoices({ ...book, defaultProfileId: null })[0]!.isDefault).toBe(true);
  });
});
