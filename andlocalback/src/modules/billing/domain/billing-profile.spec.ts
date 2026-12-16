import { describe, expect, it } from "vitest";
import { billingBookOwner, normalizeBillingProfile } from "./billing-profile";

const valid = { ruc: " 1790-0123-45001 ", name: "  Comercial   Pérez S.A. ", email: " Pagos@Perez.EC ", address: "  Av. Amazonas  ", phone: "099-123-4567" };

describe("datos de facturación de la libreta", () => {
  it("se normalizan: RUC sin guiones, espacios, correo en minúsculas y teléfono sin guiones", () => {
    expect(normalizeBillingProfile(valid)).toEqual({
      ruc: "1790012345001", name: "Comercial Pérez S.A.", email: "pagos@perez.ec", address: "Av. Amazonas", phone: "0991234567",
    });
  });

  it("dirección y teléfono son opcionales", () => {
    expect(normalizeBillingProfile({ ...valid, address: "  ", phone: undefined })).toMatchObject({ address: null, phone: null });
  });

  it.each([
    [{ name: "A" }, "nombre o razón social es obligatorio"],
    [{ name: "x".repeat(301) }, "hasta 300"],
    [{ email: "" }, "ahí llega la factura"],
    [{ email: "pagos@" }, "correo no es válido"],
    [{ address: "x".repeat(301) }, "dirección admite hasta 300"],
    [{ phone: "12345" }, "entre 7 y 15 dígitos"],
  ])("rechaza %o", (change, message) => {
    expect(() => normalizeBillingProfile({ ...valid, ...change })).toThrow(expect.objectContaining({ code: "INVALID_BILLING_PROFILE", message: expect.stringContaining(message) }));
  });

  it.each([
    ["", "obligatorio"],
    ["1790012345000", "establecimiento"],
    ["179001234500", "13 dígitos"],
  ])("el RUC %s se rechaza con el motivo de siempre", (ruc, message) => {
    expect(() => normalizeBillingProfile({ ...valid, ruc })).toThrow(expect.objectContaining({ code: "INVALID_RUC", message: expect.stringContaining(message) }));
  });

  it("la libreta es de la empresa si la sucursal tiene una; si no, del cliente", () => {
    expect(billingBookOwner({ id: "c1", groupId: "g1" })).toEqual({ groupId: "g1" });
    expect(billingBookOwner({ id: "c1", groupId: null })).toEqual({ clientId: "c1" });
  });
});
