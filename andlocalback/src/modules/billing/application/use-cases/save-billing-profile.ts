import { BillingProfile, BillingProfileInput, MAX_BILLING_PROFILES, billingProfileNotFound, normalizeBillingProfile } from "../../domain/billing-profile";
import { BillingBookRepository } from "../ports/billing-book.repository";
import { requireBillingBook } from "./billing-book-access";

export type AddBillingProfileCommand = Readonly<{ clientId: string; profile: BillingProfileInput; makeDefault?: boolean }>;
export type UpdateBillingProfileCommand = Readonly<{ clientId: string; profileId: string; profile: BillingProfileInput }>;

export class AddBillingProfile {
  constructor(
    private readonly books: BillingBookRepository,
    private readonly newId: () => string,
  ) {}

  async execute(command: AddBillingProfileCommand): Promise<BillingProfile> {
    const data = normalizeBillingProfile(command.profile);
    const { owner } = await requireBillingBook(this.books, command.clientId);
    return this.books.create(owner, this.newId(), data, command.makeDefault === true, MAX_BILLING_PROFILES);
  }
}

export class UpdateBillingProfile {
  constructor(private readonly books: BillingBookRepository) {}

  async execute(command: UpdateBillingProfileCommand): Promise<BillingProfile> {
    const data = normalizeBillingProfile(command.profile);
    const { owner } = await requireBillingBook(this.books, command.clientId);
    const updated = await this.books.update(owner, command.profileId, data);
    if (!updated) throw billingProfileNotFound();
    return updated;
  }
}
