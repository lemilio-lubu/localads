import { ApplicationError } from "../../../../common/errors/application.error";
import { InvoiceAuthorizationPersistencePort, InvoiceIssuer } from "../ports/invoice-issuer.ports";
import { ArchiveEntry, ArchiveWriter, PaymentDocumentLine, PaymentDocumentsPort, PaymentDocumentsScope, PaymentSummaryRenderer } from "../ports/payment-documents.ports";
import { InvoiceViewer } from "./get-invoice-document";

export const MAX_PAYMENT_DOCUMENT_LINES = 50;

export type DownloadPaymentDocumentsCommand = Readonly<{ receiptId: string; viewer: InvoiceViewer }>;
export type PaymentDocumentsArchive = Readonly<{ content: Uint8Array; mimeType: "application/zip"; filename: string }>;

export class DownloadPaymentDocuments {
  constructor(
    private readonly payments: PaymentDocumentsPort,
    private readonly invoices: InvoiceAuthorizationPersistencePort,
    private readonly issuer: InvoiceIssuer,
    private readonly summary: PaymentSummaryRenderer,
    private readonly archive: ArchiveWriter,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(command: DownloadPaymentDocumentsCommand): Promise<PaymentDocumentsArchive> {
    const source = await this.payments.loadPaymentDocuments(command.receiptId, scopeOf(command.viewer));
    if (!source) throw new ApplicationError("PAYMENT_NOT_FOUND", "El pago no existe", 404);
    if (source.lines.length > MAX_PAYMENT_DOCUMENT_LINES) {
      throw new ApplicationError("PAYMENT_TOO_LARGE", `Este pago cubre más de ${MAX_PAYMENT_DOCUMENT_LINES} recargas: descarga sus facturas una a una`, 409);
    }
    const issued = source.lines.filter((line) => line.invoice?.issued);
    if (!issued.length) throw new ApplicationError("PAYMENT_WITHOUT_INVOICES", "Este pago todavía no tiene facturas emitidas", 409);
    const generatedAt = this.now();
    const entries: ArchiveEntry[] = [];
    for (const line of issued) entries.push(await this.invoiceEntry(line));
    entries.push({ name: `resumen-pago-${source.receipt.code}.pdf`, content: this.summary.render(source, generatedAt) });
    return { content: this.archive.write(entries, generatedAt), mimeType: "application/zip", filename: `pago-${source.receipt.code}.zip` };
  }

  private async invoiceEntry(line: PaymentDocumentLine): Promise<ArchiveEntry> {
    const invoice = line.invoice!;
    const document = await this.invoices.loadDocumentSource(invoice.id);
    if (!document?.authorization) throw new ApplicationError("INVOICE_NOT_AUTHORIZED", "Una factura del pago todavía no está autorizada", 409);
    const { content } = await this.issuer.document(document.request, document.authorization);
    return { name: `factura-${invoice.fiscalNumber ?? invoice.invoiceNumber}.pdf`, content };
  }
}

function scopeOf(viewer: InvoiceViewer): PaymentDocumentsScope {
  if (viewer.role === "CLIENT") return { clientIds: viewer.clientIds };
  if (viewer.role === "GESTOR") return { managerId: viewer.userId };
  return {};
}
