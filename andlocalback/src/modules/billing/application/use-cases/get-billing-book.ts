import { BillingRecipient } from "../../../recharges/domain/value-objects/billing-recipient";
import { BillingProfile } from "../../domain/billing-profile";
import { BillingBookRepository, BranchBillingEmail } from "../ports/billing-book.repository";
import { requireBillingBook } from "./billing-book-access";

export type BillingBookView = Readonly<{ ownData: BillingRecipient; branchEmails: readonly BranchBillingEmail[]; profiles: readonly BillingProfile[]; defaultProfileId: string | null }>;

export class GetBillingBook {
  constructor(private readonly books: BillingBookRepository) {}

  async execute(command: Readonly<{ clientId: string; visibleClientIds?: readonly string[] }>): Promise<BillingBookView> {
    const { owner, ownData } = await requireBillingBook(this.books, command.clientId);
    const [profiles, branchEmails] = await Promise.all([this.books.list(owner), this.books.branchEmails(owner, command.visibleClientIds ?? [command.clientId])]);
    return { ownData, branchEmails, profiles, defaultProfileId: profiles.find((profile) => profile.isDefault)?.id ?? null };
  }
}
