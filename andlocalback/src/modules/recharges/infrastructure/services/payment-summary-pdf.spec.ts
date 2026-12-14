import { describe, expect, it } from "vitest";
import { PaymentDocumentLine, PaymentDocumentsSource } from "../../application/ports/payment-documents.ports";
import { AdvertisingPlatform, VerificationStatus } from "../../domain/recharge.types";
import { invoiceLabel, issuedCount, PaymentSummaryPdf, summaryAmount, summaryTime } from "./payment-summary-pdf";
import { PdfPage } from "./pdf/pdf-page";

const line = (overrides: Partial<PaymentDocumentLine> = {}): PaymentDocumentLine => ({
  transactionId: "t1",
  transactionCode: "REC-1",
  createdAt: new Date("2026-12-11T15:00:00.000Z"),
  platforms: [AdvertisingPlatform.META, AdvertisingPlatform.GOOGLE],
  branch: "Bogati · Quicentro",
  billedTo: { name: "Bogati S.A.", idNumber: "1792345678001" },
  totalAmount: 661.25,
  invoice: { id: "i1", invoiceNumber: "FAC-REC-1", fiscalNumber: "001-001-000000431", issued: true, manual: false },
  ...overrides,
});

const source = (lines: readonly PaymentDocumentLine[]): PaymentDocumentsSource => ({
  receipt: { id: "r1", code: "TX-7K3M9QX2", createdAt: new Date("2026-12-12T15:42:00.000Z"), amount: 1124.13, partial: false, verificationStatus: VerificationStatus.UNDER_REVIEW },
  holder: { name: "Bogati S.A.", idNumber: "1792345678001" },
  lines,
});

const pdfText = (content: Uint8Array) => Buffer.from(content).toString("latin1");
const shown = (content: Uint8Array) => [...pdfText(content).matchAll(/\((.*?)\) Tj/g)].map((match) => match[1]!.replace(/\\([()\\])/g, "$1").replace(/\x85/g, "…").replace(/\x92/g, "’"));
const generatedAt = new Date("2026-12-13T14:15:00.000Z");

describe("resumen del pago", () => {
  it("importes con miles y centavos al estilo de Ecuador", () => {
    expect(summaryAmount(1124.13)).toBe("1.124,13");
    expect(summaryAmount(0.5)).toBe("0,50");
    expect(summaryAmount(1234567)).toBe("1.234.567,00");
    expect(summaryAmount(-12.3)).toBe("-12,30");
    expect(summaryTime(generatedAt)).toBe("09:15");
  });

  it("cada fila dice su número del SRI, el interno si aún no lo hay, o que falta", () => {
    expect(invoiceLabel(line())).toBe("001-001-000000431");
    expect(invoiceLabel(line({ invoice: { id: "i", invoiceNumber: "FAC-REC-9", fiscalNumber: null, issued: true, manual: false } }))).toBe("FAC-REC-9");
    expect(invoiceLabel(line({ invoice: null }))).toBe("Pendiente de emitir");
    expect(invoiceLabel(line({ invoice: { id: "i", invoiceNumber: "FAC-REC-9", fiscalNumber: null, issued: false, manual: false } }))).toBe("Pendiente de emitir");
    expect(invoiceLabel(line({ invoice: { id: "i", invoiceNumber: "FAC-REC-9", fiscalNumber: "001-001-7", issued: false, manual: true } }))).toBe("A mano · 001-001-7");
    expect(invoiceLabel(line({ invoice: { id: "i", invoiceNumber: "FAC-REC-9", fiscalNumber: null, issued: false, manual: true } }))).toBe("Facturada a mano");
  });

  it("cuenta las emitidas y suma al centavo", () => {
    const lines = [line({ totalAmount: 661.25 }), line({ totalAmount: 330.63, billedTo: { name: "Inversiones Duarte", idNumber: "1791122334001" } }), line({ totalAmount: 132.25, invoice: null })];
    expect(issuedCount(source(lines))).toEqual({ issued: 2, issuedTotal: 991.88, covered: 1124.13 });
  });

  it("la hoja dice que no es una factura y lleva AND, el cliente, la transferencia, cada recarga y los totales", () => {
    const lines = [line(), line({ transactionId: "t2", branch: "Bogati · Cumbayá", billedTo: { name: "Inversiones Duarte Cía. Ltda.", idNumber: "1791122334001" }, totalAmount: 330.63, platforms: [AdvertisingPlatform.META] }), line({ transactionId: "t3", invoice: null, platforms: [AdvertisingPlatform.TIKTOK], totalAmount: 132.25 })];
    const pdf = new PaymentSummaryPdf().render(source(lines), generatedAt);
    expect(pdfText(pdf).startsWith("%PDF-1.4")).toBe(true);
    const text = shown(pdf);
    expect(text).toEqual(expect.arrayContaining([
      "Resumen de pago", "TX-7K3M9QX2", "No es una factura", "ANDMD SAS", "R.U.C.: 1793224091001",
      "Bogati S.A.", "RUC 1792345678001", "12/12/2026 · US$ 1.124,13", "Estado: en verificación",
      "001-001-000000431", "11/12/2026 · Meta, Google", "Bogati · Cumbayá", "Inversiones Duarte Cía. Ltda.", "330,63",
      "Pendiente de emitir", "11/12/2026 · TikTok",
      "Total cubierto por esta transferencia", "US$ 1.124,13", "Facturas emitidas · 2 de 3", "991,88", "Página 1 de 1",
    ]));
    expect(text.join(" ")).toContain("generado por Local Ads el 13/12/2026 a las 09:15");
    expect(text.join(" ")).toContain("La factura pendiente se incluirá cuando se emita");
  });

  it("sin pendientes no promete nada más, y sin verificación la transferencia queda como recibida", () => {
    const pdf = new PaymentSummaryPdf().render({ ...source([line()]), receipt: { ...source([]).receipt, verificationStatus: null } }, generatedAt);
    const text = shown(pdf).join(" ");
    expect(text).toContain("Estado: recibida");
    expect(text).not.toContain("pendiente");
  });

  it("con alcance parcial el importe dice que es solo lo de tus sucursales", () => {
    const partial = source([line()]);
    const text = shown(new PaymentSummaryPdf().render({ ...partial, receipt: { ...partial.receipt, amount: 132.25, partial: true } }, generatedAt));
    expect(text).toContain("12/12/2026 · tus sucursales: US$ 132,25");
  });

  it("los signos tipográficos salen como en Windows y lo que no existe como ?", () => {
    const text = shown(new PaymentSummaryPdf().render(source([line({ billedTo: { name: "José D’Angelo", idNumber: null }, branch: "Jose\u0301 Norte 😀" })]), generatedAt));
    expect(text).toContain("José D’Angelo");
    expect(text).toContain("José Norte ?");
  });

  it("muchas recargas pasan a otra página con la cabecera repetida y la numeración", () => {
    const lines = Array.from({ length: 50 }, (_, index) => line({ transactionId: `t${index}`, branch: `Sucursal ${index}` }));
    const pdf = new PaymentSummaryPdf().render(source(lines), generatedAt);
    expect(pdfText(pdf)).toContain("/Count 3");
    const text = shown(pdf);
    expect(text.filter((value) => value === "Factura (SRI)")).toHaveLength(3);
    expect(text).toEqual(expect.arrayContaining(["Sucursal 0", "Sucursal 49", "Página 1 de 3", "Página 3 de 3", "Resumen de pago TX-7K3M9QX2 · continuación"]));
  });

  it("los nombres largos se recortan para no pisar la columna de al lado", () => {
    const name = "Compañía de Inversiones y Representaciones Comerciales del Pacífico Sociedad Anónima";
    const text = shown(new PaymentSummaryPdf().render(source([line({ billedTo: { name, idNumber: null } })]), generatedAt));
    expect(text.some((value) => value.endsWith("…") && name.startsWith(value.slice(0, -1)))).toBe(true);
    expect(text).toContain("RUC sin registrar");
    const page = new PdfPage();
    const cut = text.find((value) => value.endsWith("…"))!;
    expect(page.width(cut, 8.5)).toBeLessThanOrEqual(167);
    expect(page.width(`${cut.slice(0, -1)}x…`, 8.5)).toBeGreaterThan(167);
  });
});
