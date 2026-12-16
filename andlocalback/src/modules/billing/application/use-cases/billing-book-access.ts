import { ApplicationError } from "../../../../common/errors/application.error";
import { BillingBookHolder, BillingBookRepository } from "../ports/billing-book.repository";

export async function requireBillingBook(books: BillingBookRepository, clientId: string): Promise<BillingBookHolder> {
  const holder = await books.holderOf(clientId);
  if (!holder) throw new ApplicationError("CLIENT_NOT_FOUND", "El cliente no existe", 404);
  return holder;
}
