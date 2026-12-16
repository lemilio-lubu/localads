import type { AdvertisingPlatform, VerificationStatus } from "../../domain/recharge.types";

export type PaymentDocumentsScope = Readonly<{ clientIds?: readonly string[]; managerId?: string }>;

export type PaymentDocumentParty = Readonly<{ name: string; idNumber: string | null }>;

export type PaymentDocumentLine = Readonly<{
  transactionId: string;
  transactionCode: string;
  createdAt: Date;
  platforms: readonly AdvertisingPlatform[];
  branch: string;
  billedTo: PaymentDocumentParty;
  totalAmount: number;
  invoice: Readonly<{ id: string; invoiceNumber: string; fiscalNumber: string | null; issued: boolean; manual: boolean }> | null;
}>;

export type PaymentDocumentsSource = Readonly<{
  receipt: Readonly<{ id: string; code: string; createdAt: Date; amount: number; partial: boolean; verificationStatus: VerificationStatus | null }>;
  holder: PaymentDocumentParty;
  lines: readonly PaymentDocumentLine[];
}>;

export interface PaymentDocumentsPort {
  loadPaymentDocuments(receiptId: string, scope: PaymentDocumentsScope): Promise<PaymentDocumentsSource | null>;
}

export type ArchiveEntry = Readonly<{ name: string; content: Uint8Array }>;

export interface ArchiveWriter {
  write(entries: readonly ArchiveEntry[], modifiedAt: Date): Uint8Array;
}

export interface PaymentSummaryRenderer {
  render(source: PaymentDocumentsSource, generatedAt: Date): Uint8Array;
}

export const PAYMENT_DOCUMENTS_PERSISTENCE = Symbol("PAYMENT_DOCUMENTS_PERSISTENCE");
export const ARCHIVE_WRITER = Symbol("ARCHIVE_WRITER");
export const PAYMENT_SUMMARY_RENDERER = Symbol("PAYMENT_SUMMARY_RENDERER");
