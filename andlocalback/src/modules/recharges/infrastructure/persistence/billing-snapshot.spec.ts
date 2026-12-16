import { describe, expect, it } from "vitest";
import { frozenBillingRecipient } from "./billing-snapshot";

describe("la copia guardada en la recarga", () => {
  const snapshot = { billingName: "Bogati S.A.", billingIdType: "RUC", billingId: "1792345678001", billingEmail: "facturacion@bogati.ec", billingAddress: null, billingPhone: null, billingBranch: "Bogati Quicentro" };

  it("se lee tal cual se guardó", () => {
    expect(frozenBillingRecipient(snapshot)).toEqual({ name: "Bogati S.A.", idType: "RUC", idNumber: "1792345678001", email: "facturacion@bogati.ec", address: null, phone: null, branch: "Bogati Quicentro" });
  });

  it("sin nombre, tipo o correo no hay copia y se usa la ficha", () => {
    expect(frozenBillingRecipient({ ...snapshot, billingName: null })).toBeNull();
    expect(frozenBillingRecipient({ ...snapshot, billingIdType: null })).toBeNull();
    expect(frozenBillingRecipient({ ...snapshot, billingEmail: null })).toBeNull();
  });

  it("con un tipo de identificación desconocido falla en vez de facturar con otros datos", () => {
    expect(() => frozenBillingRecipient({ ...snapshot, billingIdType: "DNI" })).toThrow("DNI");
  });
});
