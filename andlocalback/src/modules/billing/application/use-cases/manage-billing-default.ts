import { billingProfileNotFound } from "../../domain/billing-profile";
import { BillingBookRepository } from "../ports/billing-book.repository";
import { requireBillingBook } from "./billing-book-access";

export class ArchiveBillingProfile {
  constructor(private readonly books: BillingBookRepository) {}

  async execute(command: Readonly<{ clientId: string; profileId: string }>): Promise<void> {
    const { owner } = await requireBillingBook(this.books, command.clientId);
    if (!(await this.books.archive(owner, command.profileId))) throw billingProfileNotFound();
  }
}

export class SetDefaultBillingProfile {
  constructor(private readonly books: BillingBookRepository) {}

  async execute(command: Readonly<{ clientId: string; profileId: string | null }>): Promise<void> {
    const { owner } = await requireBillingBook(this.books, command.clientId);
    if (!(await this.books.setDefault(owner, command.profileId))) throw billingProfileNotFound();
  }
}
