import { randomUUID } from "node:crypto";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { BILLING_BOOK_REPOSITORY, BillingBookRepository } from "./application/ports/billing-book.repository";
import { GetBillingBook } from "./application/use-cases/get-billing-book";
import { ArchiveBillingProfile, SetDefaultBillingProfile } from "./application/use-cases/manage-billing-default";
import { AddBillingProfile, UpdateBillingProfile } from "./application/use-cases/save-billing-profile";
import { PrismaBillingBookRepository } from "./infrastructure/prisma-billing-book.repository";
import { BillingProfilesController } from "./presentation/billing-profiles.controller";

@Module({
  imports: [AuthModule],
  controllers: [BillingProfilesController],
  providers: [
    PrismaBillingBookRepository,
    { provide: BILLING_BOOK_REPOSITORY, useExisting: PrismaBillingBookRepository },
    { provide: GetBillingBook, inject: [BILLING_BOOK_REPOSITORY], useFactory: (books: BillingBookRepository) => new GetBillingBook(books) },
    { provide: AddBillingProfile, inject: [BILLING_BOOK_REPOSITORY], useFactory: (books: BillingBookRepository) => new AddBillingProfile(books, randomUUID) },
    { provide: UpdateBillingProfile, inject: [BILLING_BOOK_REPOSITORY], useFactory: (books: BillingBookRepository) => new UpdateBillingProfile(books) },
    { provide: ArchiveBillingProfile, inject: [BILLING_BOOK_REPOSITORY], useFactory: (books: BillingBookRepository) => new ArchiveBillingProfile(books) },
    { provide: SetDefaultBillingProfile, inject: [BILLING_BOOK_REPOSITORY], useFactory: (books: BillingBookRepository) => new SetDefaultBillingProfile(books) },
  ],
})
export class BillingModule {}
