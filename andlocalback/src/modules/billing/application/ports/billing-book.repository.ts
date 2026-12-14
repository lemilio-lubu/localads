import { BillingRecipient } from "../../../recharges/domain/value-objects/billing-recipient";
import { BillingBookOwner, BillingProfile, BillingProfileData } from "../../domain/billing-profile";

export const BILLING_BOOK_REPOSITORY = Symbol("BILLING_BOOK_REPOSITORY");

export type BillingBookHolder = Readonly<{ owner: BillingBookOwner; ownData: BillingRecipient }>;
export type BranchBillingEmail = Readonly<{ branch: string; email: string }>;

export interface BillingBookRepository {
  holderOf(clientId: string): Promise<BillingBookHolder | null>;
  list(owner: BillingBookOwner): Promise<BillingProfile[]>;
  branchEmails(owner: BillingBookOwner, clientIds: readonly string[]): Promise<BranchBillingEmail[]>;
  create(owner: BillingBookOwner, id: string, data: BillingProfileData, makeDefault: boolean, limit: number): Promise<BillingProfile>;
  update(owner: BillingBookOwner, id: string, data: BillingProfileData): Promise<BillingProfile | null>;
  archive(owner: BillingBookOwner, id: string): Promise<boolean>;
  setDefault(owner: BillingBookOwner, id: string | null): Promise<boolean>;
}
