import { PaymentDocumentLine, PaymentDocumentsSource, PaymentSummaryRenderer } from "../../application/ports/payment-documents.ports";
import { AdvertisingPlatform, VerificationStatus } from "../../domain/recharge.types";
import { AND_EMITTER, InvoiceEmitter } from "./and-emitter";
import { rideDate } from "./invoice-pdf";
import { AND_LOGO, svgPathToPdf } from "./pdf/and-logo";
import { hex, PAGE_HEIGHT, PAGE_WIDTH, PdfPage, pdfDocument, TextStyle } from "./pdf/pdf-page";

const INK = hex("#262626");
const MUTED = hex("#717171");
const BORDER = hex("#c9c9c9");
const RULE = hex("#e3e3e3");
const BLUE = hex("#2e8dcc");
const WHITE = hex("#ffffff");
const WARNING = hex("#b42318");
const WARNING_SURFACE = hex("#fdecea");
const LOGO_OPS = svgPathToPdf(AND_LOGO.path);
const MARGIN = 30;
const RIGHT = PAGE_WIDTH - MARGIN;
const ROW_HEIGHT = 32;
const FOOTER_TOP = PAGE_HEIGHT - 60;
const COLUMNS = { invoice: MARGIN + 8, branch: 196, billedTo: 330, total: RIGHT - 8 } as const;

const PLATFORM_NAMES: Readonly<Record<AdvertisingPlatform, string>> = { META: "Meta", GOOGLE: "Google", TIKTOK: "TikTok" };
const VERIFICATION_LABELS: Readonly<Record<VerificationStatus, string>> = {
  EN_REVISION: "en verificación",
  VERIFICADA_AUTOMATICAMENTE: "verificada",
  APROBADA: "aprobada",
  RECHAZADA: "rechazada",
};

const body = (size = 8.5): TextStyle => ({ size, color: INK });
const muted = (size = 8.5): TextStyle => ({ size, color: MUTED });
const bold = (size = 8.5): TextStyle => ({ size, font: "bold", color: INK });

export function summaryAmount(value: number): string {
  const [units, cents] = Math.abs(value).toFixed(2).split(".");
  return `${value < 0 ? "-" : ""}${units!.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${cents}`;
}

export function summaryTime(value: Date): string {
  return new Intl.DateTimeFormat("es-EC", { timeZone: "America/Guayaquil", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(value);
}

export function invoiceLabel(line: PaymentDocumentLine): string {
  if (!line.invoice) return "Pendiente de emitir";
  if (line.invoice.manual) return line.invoice.fiscalNumber ? `A mano · ${line.invoice.fiscalNumber}` : "Facturada a mano";
  if (!line.invoice.issued) return "Pendiente de emitir";
  return line.invoice.fiscalNumber ?? line.invoice.invoiceNumber;
}

export function issuedCount(source: PaymentDocumentsSource): { issued: number; issuedTotal: number; covered: number } {
  const issued = source.lines.filter((line) => line.invoice?.issued);
  const cents = (lines: readonly PaymentDocumentLine[]) => lines.reduce((sum, line) => sum + Math.round(line.totalAmount * 100), 0) / 100;
  return { issued: issued.length, issuedTotal: cents(issued), covered: cents(source.lines) };
}

export class PaymentSummaryPdf implements PaymentSummaryRenderer {
  constructor(private readonly emitter: InvoiceEmitter = AND_EMITTER) {}

  render(source: PaymentDocumentsSource, generatedAt: Date): Uint8Array {
    const pages: PdfPage[] = [];
    let page = this.firstPage(source);
    pages.push(page);
    let y = this.tableHeader(page, 232);
    for (const line of source.lines) {
      if (y + ROW_HEIGHT > FOOTER_TOP - 10) {
        page = new PdfPage();
        pages.push(page);
        page.text(MARGIN, 44, `Resumen de pago ${source.receipt.code} · continuación`, bold(10));
        y = this.tableHeader(page, 58);
      }
      this.row(page, y, line);
      y += ROW_HEIGHT;
    }
    if (y + 100 > FOOTER_TOP) {
      page = new PdfPage();
      pages.push(page);
      y = 40;
    }
    this.totals(page, y + 8, source, generatedAt);
    pages.forEach((each, index) => each.text(RIGHT, PAGE_HEIGHT - 24, `Página ${index + 1} de ${pages.length}`, { ...muted(7.5), align: "right" }));
    return pdfDocument(pages);
  }

  private firstPage(source: PaymentDocumentsSource): PdfPage {
    const page = new PdfPage();
    const top = 30;
    page.path(MARGIN, top, 70 / AND_LOGO.width, LOGO_OPS, hex(AND_LOGO.color));
    page.text(MARGIN, top + 62, this.emitter.legalName, bold(12));
    page.text(MARGIN, top + 76, this.emitter.tradeName, body(9));
    page.text(MARGIN, top + 90, `R.U.C.: ${this.emitter.ruc}`, body());
    page.text(MARGIN, top + 103, `Dirección: ${this.emitter.headOffice}`, body());

    page.text(RIGHT, top + 18, "Resumen de pago", { ...bold(15), align: "right" });
    page.text(RIGHT, top + 36, source.receipt.code, { size: 11, font: "mono", color: INK, align: "right" });
    const warning = "No es una factura";
    const warningWidth = page.width(warning, 9, "bold") + 20;
    page.rect(RIGHT - warningWidth, top + 48, warningWidth, 20, { fill: WARNING_SURFACE, stroke: WARNING, radius: 4 });
    page.text(RIGHT - warningWidth / 2, top + 62, warning, { size: 9, font: "bold", color: WARNING, align: "center" });

    const boxTop = top + 120;
    const half = (RIGHT - MARGIN - 12) / 2;
    page.rect(MARGIN, boxTop, half, 66, { stroke: BORDER, radius: 6 });
    page.rect(MARGIN + half + 12, boxTop, half, 66, { stroke: BORDER, radius: 6 });
    page.text(MARGIN + 12, boxTop + 18, "Cliente", muted());
    const holder = page.wrap(source.holder.name, half - 24, 10, "bold").slice(0, 2);
    holder.forEach((text, index) => page.text(MARGIN + 12, boxTop + 34 + index * 13, text, bold(10)));
    page.text(MARGIN + 12, boxTop + 36 + holder.length * 13, source.holder.idNumber ? `RUC ${source.holder.idNumber}` : "RUC sin registrar", body());

    const transferX = MARGIN + half + 24;
    page.text(transferX, boxTop + 18, "Transferencia", muted());
    const amount = `${source.receipt.partial ? "tus sucursales: " : ""}US$ ${summaryAmount(source.receipt.amount)}`;
    page.text(transferX, boxTop + 34, fit(page, `${rideDate(source.receipt.createdAt)} · ${amount}`, half - 24, 10, "bold"), bold(10));
    const status = source.receipt.verificationStatus ? VERIFICATION_LABELS[source.receipt.verificationStatus] : "recibida";
    page.text(transferX, boxTop + 49, `Estado: ${status}`, body());
    return page;
  }

  private tableHeader(page: PdfPage, top: number): number {
    page.rect(MARGIN, top, RIGHT - MARGIN, 20, { fill: BLUE });
    const header = (x: number, text: string, align: "left" | "right" = "left") => page.text(x, top + 13, text, { size: 8, color: WHITE, align });
    header(COLUMNS.invoice, "Factura (SRI)");
    header(COLUMNS.branch, "Sucursal");
    header(COLUMNS.billedTo, "A nombre de");
    header(COLUMNS.total, "Total", "right");
    return top + 20;
  }

  private row(page: PdfPage, top: number, line: PaymentDocumentLine): void {
    const first = top + 13;
    const second = top + 25;
    const label = invoiceLabel(line);
    page.text(COLUMNS.invoice, first, fit(page, label, COLUMNS.branch - COLUMNS.invoice - 10, 8.5, "bold"), line.invoice?.issued ? bold() : { ...bold(), color: MUTED });
    page.text(COLUMNS.invoice, second, fit(page, `${rideDate(line.createdAt)} · ${line.platforms.map((platform) => PLATFORM_NAMES[platform]).join(", ")}`, COLUMNS.branch - COLUMNS.invoice - 10, 7.5), muted(7.5));
    page.wrap(line.branch, COLUMNS.billedTo - COLUMNS.branch - 10, 8.5).slice(0, 2).forEach((text, index) => page.text(COLUMNS.branch, first + index * 12, text, body()));
    page.text(COLUMNS.billedTo, first, fit(page, line.billedTo.name, COLUMNS.total - 60 - COLUMNS.billedTo, 8.5), body());
    page.text(COLUMNS.billedTo, second, line.billedTo.idNumber ? `RUC ${line.billedTo.idNumber}` : "RUC sin registrar", muted(7.5));
    page.text(COLUMNS.total, first, summaryAmount(line.totalAmount), { ...body(), align: "right" });
    page.line(MARGIN, top + ROW_HEIGHT, RIGHT, top + ROW_HEIGHT, RULE);
  }

  private totals(page: PdfPage, top: number, source: PaymentDocumentsSource, generatedAt: Date): void {
    const { issued, issuedTotal, covered } = issuedCount(source);
    page.text(MARGIN + 8, top + 14, "Total cubierto por esta transferencia", bold(9.5));
    page.text(COLUMNS.total, top + 14, `US$ ${summaryAmount(covered)}`, { ...bold(9.5), align: "right" });
    page.text(MARGIN + 8, top + 30, `Facturas emitidas · ${issued} de ${source.lines.length}`, body());
    page.text(COLUMNS.total, top + 30, summaryAmount(issuedTotal), { ...body(), align: "right" });
    const pending = source.lines.length - issued;
    const note = [
      `Documento informativo generado por Local Ads el ${rideDate(generatedAt)} a las ${summaryTime(generatedAt)}.`,
      "Las facturas electrónicas autorizadas por el SRI son las que tienen validez tributaria y van junto a este resumen.",
      pending ? (pending === 1 ? "La factura pendiente se incluirá cuando se emita: vuelve a descargar entonces." : "Las facturas pendientes se incluirán cuando se emitan: vuelve a descargar entonces.") : "",
    ].filter(Boolean).join(" ");
    page.wrap(note, RIGHT - MARGIN - 16, 7.5).forEach((text, index) => page.text(MARGIN + 8, top + 52 + index * 10, text, muted(7.5)));
    page.line(MARGIN, top, RIGHT, top, BORDER);
  }
}

function fit(page: PdfPage, text: string, maxWidth: number, size: number, font: "regular" | "bold" = "regular"): string {
  if (page.width(text, size, font) <= maxWidth) return text;
  let cut = text.length;
  while (cut > 1 && page.width(`${text.slice(0, cut)}…`, size, font) > maxWidth) cut--;
  return `${text.slice(0, cut)}…`;
}
