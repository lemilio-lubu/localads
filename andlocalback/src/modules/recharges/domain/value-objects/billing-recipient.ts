export const BILLING_ID_TYPES = ["RUC"] as const;
export type BillingIdType = (typeof BILLING_ID_TYPES)[number];

export type BillingRecipient = Readonly<{
  name: string;
  idType: BillingIdType;
  idNumber: string | null;
  email: string;
  address: string | null;
  phone: string | null;
  branch: string | null;
}>;

export type BillingAccountHolder = Readonly<{
  name: string;
  ruc: string | null;
  email: string;
  address: string | null;
  phone: string | null;
  companyLegalName: string | null;
}>;

export function billingRecipientOf(holder: BillingAccountHolder): BillingRecipient {
  const ownData = { idType: "RUC" as const, idNumber: holder.ruc, email: holder.email, address: holder.address, phone: holder.phone };
  return holder.companyLegalName === null
    ? { ...ownData, name: holder.name, branch: null }
    : { ...ownData, name: holder.companyLegalName, branch: holder.name };
}

export function isBillingIdType(value: string): value is BillingIdType {
  return (BILLING_ID_TYPES as readonly string[]).includes(value);
}
