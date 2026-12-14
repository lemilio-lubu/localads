import { Prisma } from "../../../../database/prisma-client";
import { OWN_BILLING_DATA, billingBookOwner, billingProfileNotFound } from "../../../billing/domain/billing-profile";
import { BillingRecipient, billingRecipientOf, isBillingIdType } from "../../domain/value-objects/billing-recipient";

export const billingHolderSelect = {
  name: true,
  ruc: true,
  email: true,
  address: true,
  phone: true,
  group: { select: { legalName: true } },
} satisfies Prisma.ClientSelect;

export const billingSnapshotSelect = {
  billingName: true,
  billingIdType: true,
  billingId: true,
  billingEmail: true,
  billingAddress: true,
  billingPhone: true,
  billingBranch: true,
} satisfies Prisma.RechargeTransactionSelect;

const billingProfileSelect = {
  id: true,
  ruc: true,
  name: true,
  email: true,
  address: true,
  phone: true,
} satisfies Prisma.BillingProfileSelect;

type BillingHolderRecord = Prisma.ClientGetPayload<{ select: typeof billingHolderSelect }>;
type BillingSnapshotRecord = Prisma.RechargeTransactionGetPayload<{ select: typeof billingSnapshotSelect }>;
type BillingProfileRecord = Prisma.BillingProfileGetPayload<{ select: typeof billingProfileSelect }>;
export type BillingSnapshotColumns = Required<Pick<Prisma.RechargeTransactionUncheckedCreateInput, keyof typeof billingSnapshotSelect>>;
export type FrozenBillingColumns = BillingSnapshotColumns & Readonly<{ billingProfileId: string | null }>;

export function currentBillingRecipient(client: BillingHolderRecord): BillingRecipient {
  return billingRecipientOf({
    name: client.name,
    ruc: client.ruc,
    email: client.email,
    address: client.address,
    phone: client.phone,
    companyLegalName: client.group?.legalName ?? null,
  });
}

export function billingSnapshotColumns(recipient: BillingRecipient): BillingSnapshotColumns {
  return {
    billingName: recipient.name,
    billingIdType: recipient.idType,
    billingId: recipient.idNumber,
    billingEmail: recipient.email,
    billingAddress: recipient.address,
    billingPhone: recipient.phone,
    billingBranch: recipient.branch,
  };
}

export function frozenBillingRecipient(snapshot: BillingSnapshotRecord): BillingRecipient | null {
  const { billingName, billingIdType, billingEmail } = snapshot;
  if (billingName === null || billingIdType === null || billingEmail === null) return null;
  if (!isBillingIdType(billingIdType)) throw new Error(`Tipo de identificación de facturación desconocido: ${billingIdType}`);
  return {
    name: billingName,
    idType: billingIdType,
    idNumber: snapshot.billingId,
    email: billingEmail,
    address: snapshot.billingAddress,
    phone: snapshot.billingPhone,
    branch: snapshot.billingBranch,
  };
}

function profileColumns(profile: BillingProfileRecord): FrozenBillingColumns {
  return {
    billingName: profile.name,
    billingIdType: "RUC",
    billingId: profile.ruc,
    billingEmail: profile.email,
    billingAddress: profile.address,
    billingPhone: profile.phone,
    billingBranch: null,
    billingProfileId: profile.id,
  };
}

export async function freezeBillingRecipient(database: Prisma.TransactionClient, clientId: string, chosenProfileId: string | null): Promise<FrozenBillingColumns> {
  const client = await database.client.findUniqueOrThrow({ where: { id: clientId }, select: { ...billingHolderSelect, id: true, groupId: true } });
  const ownColumns = { ...billingSnapshotColumns(currentBillingRecipient(client)), billingProfileId: null };
  if (chosenProfileId === OWN_BILLING_DATA) return ownColumns;
  const profile = await database.billingProfile.findFirst({
    where: { ...billingBookOwner(client), archivedAt: null, ...(chosenProfileId === null ? { isDefault: true } : { id: chosenProfileId }) },
    select: billingProfileSelect,
  });
  if (chosenProfileId !== null && !profile) throw billingProfileNotFound();
  if (profile) return profileColumns(profile);
  return ownColumns;
}

export async function retakeBillingRecipient(database: Prisma.TransactionClient, transactionId: string): Promise<void> {
  const transaction = await database.rechargeTransaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: { billingProfileId: true, client: { select: billingHolderSelect } },
  });
  if (transaction.billingProfileId !== null) return;
  await database.rechargeTransaction.update({ where: { id: transactionId }, data: billingSnapshotColumns(currentBillingRecipient(transaction.client)) });
}
