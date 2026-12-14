import type { BillingBook, BillingProfile } from "../app/lib/billing-profiles-api";

export const duarte: BillingProfile = { id: "p1", ruc: "1791122334001", name: "Inversiones Duarte", email: "contabilidad@duarte.ec", address: null, phone: null, isDefault: false };

export function billingBook(overrides: Partial<BillingBook> = {}): BillingBook {
  return { ownData: { name: "Bogati S.A.", idNumber: "1790011674001", email: "facturacion@bogati.ec", branch: "Bogati Norte" }, profiles: [duarte], defaultProfileId: null, ...overrides };
}
