import { describe, expect, it, vi } from "vitest";
import type { InvoiceAuthorizationPersistencePort, InvoiceDocumentSource, InvoiceIssuer } from "../ports/invoice-issuer.ports";
import type { ArchiveEntry, PaymentDocumentLine, PaymentDocumentsSource } from "../ports/payment-documents.ports";
import { AdvertisingPlatform } from "../../domain/recharge.types";
import { DownloadPaymentDocuments, MAX_PAYMENT_DOCUMENT_LINES } from "./download-payment-documents";

const line = (id: string, invoice: PaymentDocumentLine["invoice"]): PaymentDocumentLine => ({
  transactionId: id, transactionCode: `REC-${id}`, createdAt: new Date("2026-12-11T15:00:00.000Z"), platforms: [AdvertisingPlatform.META],
  branch: "Norte", billedTo: { name: "Bogati S.A.", idNumber: "1792345678001" }, totalAmount: 10, invoice,
});
const issued = (id: string, fiscalNumber: string | null) => ({ id: `inv-${id}`, invoiceNumber: `FAC-REC-${id}`, fiscalNumber, issued: true, manual: false });
const source = (lines: readonly PaymentDocumentLine[]): PaymentDocumentsSource => ({
  receipt: { id: "r1", code: "TX-7K3M9QX2", createdAt: new Date(), amount: 10, partial: false, verificationStatus: null },
  holder: { name: "Bogati S.A.", idNumber: "1792345678001" },
  lines,
});
const authorized = (invoiceId: string): InvoiceDocumentSource => ({
  request: { invoiceId } as InvoiceDocumentSource["request"],
  authorization: { authorizationNumber: `auth-${invoiceId}`, authorizedAt: new Date(), fiscalNumber: null },
  owner: { clientId: "c1", managerId: null },
});

function setup(found: PaymentDocumentsSource | null, documents: (invoiceId: string) => InvoiceDocumentSource | null = authorized) {
  const payments = { loadPaymentDocuments: vi.fn().mockResolvedValue(found) };
  const invoices = { loadDocumentSource: vi.fn(async (invoiceId: string) => documents(invoiceId)) } as unknown as InvoiceAuthorizationPersistencePort;
  const issuer = { document: vi.fn(async (request: { invoiceId: string }) => ({ content: new TextEncoder().encode(`pdf ${request.invoiceId}`), mimeType: "application/pdf" })) } as unknown as InvoiceIssuer;
  const summary = { render: vi.fn().mockReturnValue(new TextEncoder().encode("resumen")) };
  const archive = { write: vi.fn((entries: readonly ArchiveEntry[], _modifiedAt: Date) => new TextEncoder().encode(entries.map((entry) => entry.name).join("|"))) };
  const at = new Date("2026-12-14T15:00:00.000Z");
  const subject = new DownloadPaymentDocuments(payments, invoices, issuer, summary, archive, () => at);
  return { subject, payments, invoices, issuer, summary, archive, at };
}

const client = { userId: "u1", role: "CLIENT" as const, clientIds: ["c1", "c2"] };

describe("DownloadPaymentDocuments", () => {
  it("con todas las facturas emitidas empaqueta cada una con su número del SRI o el interno, y el resumen al final", async () => {
    const found = source([line("1", issued("1", "001-001-000000431")), line("2", issued("2", null))]);
    const { subject, archive, summary, issuer, at } = setup(found);
    const result = await subject.execute({ receiptId: "r1", viewer: client });
    expect(result).toMatchObject({ mimeType: "application/zip", filename: "pago-TX-7K3M9QX2.zip" });
    const [entries, modifiedAt] = archive.write.mock.calls[0]!;
    expect(entries.map((entry) => entry.name)).toEqual(["factura-001-001-000000431.pdf", "factura-FAC-REC-2.pdf", "resumen-pago-TX-7K3M9QX2.pdf"]);
    expect(new TextDecoder().decode(entries[0]!.content)).toBe("pdf inv-1");
    expect(modifiedAt).toBe(at);
    expect(summary.render).toHaveBeenCalledWith(found, at);
    expect(issuer.document).toHaveBeenCalledTimes(2);
  });

  it("con alguna pendiente o hecha a mano solo baja las emitidas, y el resumen las lista todas", async () => {
    const manual = { id: "inv-3", invoiceNumber: "FAC-REC-3", fiscalNumber: "001-001-9", issued: false, manual: true };
    const found = source([line("1", issued("1", "001-001-000000431")), line("2", null), line("3", manual)]);
    const { subject, archive, invoices, summary } = setup(found);
    await subject.execute({ receiptId: "r1", viewer: client });
    expect(archive.write.mock.calls[0]![0].map((entry) => entry.name)).toEqual(["factura-001-001-000000431.pdf", "resumen-pago-TX-7K3M9QX2.pdf"]);
    expect(invoices.loadDocumentSource).toHaveBeenCalledTimes(1);
    expect(summary.render.mock.calls[0]![0].lines).toHaveLength(3);
  });

  it("sin ninguna factura emitida no hay descarga", async () => {
    const { subject, archive } = setup(source([line("1", null)]));
    await expect(subject.execute({ receiptId: "r1", viewer: client })).rejects.toMatchObject({ code: "PAYMENT_WITHOUT_INVOICES", status: 409 });
    expect(archive.write).not.toHaveBeenCalled();
  });

  it("un pago ajeno o inexistente responde 404 sin decir que existe", async () => {
    const { subject } = setup(null);
    await expect(subject.execute({ receiptId: "r-x", viewer: client })).rejects.toMatchObject({ code: "PAYMENT_NOT_FOUND", status: 404 });
  });

  it("el alcance sale de quien pide: sucursales del cliente, cartera del gestor y nada para el admin", async () => {
    const { subject, payments } = setup(null);
    await subject.execute({ receiptId: "r1", viewer: client }).catch(() => undefined);
    expect(payments.loadPaymentDocuments).toHaveBeenLastCalledWith("r1", { clientIds: ["c1", "c2"] });
    await subject.execute({ receiptId: "r1", viewer: { userId: "g1", role: "GESTOR", clientIds: [] } }).catch(() => undefined);
    expect(payments.loadPaymentDocuments).toHaveBeenLastCalledWith("r1", { managerId: "g1" });
    await subject.execute({ receiptId: "r1", viewer: { userId: "a1", role: "ADMIN", clientIds: [] } }).catch(() => undefined);
    expect(payments.loadPaymentDocuments).toHaveBeenLastCalledWith("r1", {});
  });

  it("un pago con demasiadas recargas se rechaza antes de pedir ninguna factura", async () => {
    const lines = Array.from({ length: MAX_PAYMENT_DOCUMENT_LINES + 1 }, (_, index) => line(String(index), issued(String(index), null)));
    const { subject, invoices } = setup(source(lines));
    await expect(subject.execute({ receiptId: "r1", viewer: client })).rejects.toMatchObject({ code: "PAYMENT_TOO_LARGE", status: 409 });
    expect(invoices.loadDocumentSource).not.toHaveBeenCalled();
    expect(MAX_PAYMENT_DOCUMENT_LINES).toBe(50);
  });

  it("si una factura emitida perdió su autorización, no entrega un paquete a medias", async () => {
    const { subject, archive } = setup(source([line("1", issued("1", null))]), () => null);
    await expect(subject.execute({ receiptId: "r1", viewer: client })).rejects.toMatchObject({ code: "INVOICE_NOT_AUTHORIZED", status: 409 });
    expect(archive.write).not.toHaveBeenCalled();
  });
});
