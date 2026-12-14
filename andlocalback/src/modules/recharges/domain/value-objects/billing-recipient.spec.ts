import { describe, expect, it } from "vitest";
import { billingRecipientOf, isBillingIdType } from "./billing-recipient";

const holder = { name: "Bogati Quicentro", ruc: "1792345678001", email: "facturacion@bogati.ec", address: "Av. Naciones Unidas", phone: "022345678" };

describe("a quién se factura una recarga", () => {
  it("un cliente sin empresa se factura con su nombre y su RUC, sin sucursal", () => {
    expect(billingRecipientOf({ ...holder, companyLegalName: null })).toEqual({
      name: "Bogati Quicentro", idType: "RUC", idNumber: "1792345678001", email: "facturacion@bogati.ec", address: "Av. Naciones Unidas", phone: "022345678", branch: null,
    });
  });

  it("una sucursal se factura a la razón social de su empresa, con la sucursal aparte", () => {
    expect(billingRecipientOf({ ...holder, companyLegalName: "Bogati S.A." })).toEqual({
      name: "Bogati S.A.", idType: "RUC", idNumber: "1792345678001", email: "facturacion@bogati.ec", address: "Av. Naciones Unidas", phone: "022345678", branch: "Bogati Quicentro",
    });
  });

  it("sin RUC, dirección ni teléfono en la ficha, la copia los deja vacíos", () => {
    expect(billingRecipientOf({ ...holder, ruc: null, address: null, phone: null, companyLegalName: null })).toMatchObject({ idNumber: null, address: null, phone: null });
  });

  it("solo reconoce RUC como tipo de identificación", () => {
    expect(["RUC", "CEDULA", ""].map(isBillingIdType)).toEqual([true, false, false]);
  });
});
