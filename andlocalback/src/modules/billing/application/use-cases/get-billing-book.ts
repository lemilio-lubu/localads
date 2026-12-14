import { BillingRecipient } from "../../../recharges/domain/value-objects/billing-recipient";
import { BillingProfile } from "../../domain/billing-profile";
import { BillingBookRepository } from "../ports/billing-book.repository";
import { requireBillingBook } from "./billing-book-access";

export type BillingBookView = Readonly<{ ownData: BillingRecipient; profiles: readonly BillingProfile[]; defaultProfileId: string | null }>;

export class GetBillingBook {
  constructor(private readonly books: BillingBookRepository) {}

  async execute(command: Readonly<{ clientId: string }>): Promise<BillingBookView> {
    const { owner, ownData } = await requireBillingBook(this.books, command.clientId);
    const profiles = await this.books.list(owner);
    return { ownData, profiles, defaultProfileId: profiles.find((profile) => profile.isDefault)?.id ?? null };
  }
}
