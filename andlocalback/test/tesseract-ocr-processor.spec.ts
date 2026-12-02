import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { TesseractOcrProcessor } from "../src/modules/recharges/infrastructure/services/tesseract-ocr-processor";

/* Con el motor real: las imágenes se dibujan aquí, al mismo tamaño que las que
   llegan por WhatsApp. Ningún dato es de un cliente. */
const text = (x: number, y: number, value: string, size: number, anchor = "start", color = "#555", weight = "normal") =>
  `<text x="${x}" y="${y}" font-family="Open Sans,Helvetica,Arial,sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${color}">${value}</text>`;

const table = (() => {
  const rows = [["", "Datos de la Transacción"], ["Tipo de Transacción", "Transferencia Local (Otros Bancos)"], ["*Número de Comprobante", "71000001"], ["*Cuenta Débito", "300000001"], ["", "Información del Beneficiario"], ["Alias", "PAUTA EJEMPLO"], ["*Institución Financiera", "B. PRODUBANCO"], ["*Nombre del Beneficiario", "AND EJEMPLO"], ["", "Datos de la Transferencia"], ["Moneda", "USD"], ["*Monto", "1,000.00"], ["Total Cargos", "0.41"], ["Fecha y Hora", "23/11/2026 13:53:16"]];
  const body = rows.map(([label, value], index) => {
    const y = 110 + index * 22;
    return label
      ? `<rect y="${y}" width="796" height="22" fill="${index % 2 ? "#eee" : "#d8d8d8"}"/>${text(323, y + 15, label, 9, "end", "#888")}${text(341, y + 15, value, 9, "start", "#444")}`
      : `<rect y="${y}" width="335" height="22" fill="#6d6d6d"/>${text(15, y + 15, value, 9, "start", "#fff")}`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="796" height="420"><rect width="796" height="420" fill="#f0f0f0"/>${text(398, 40, "Su transacción se ha realizado correctamente", 14, "middle", "#e8941a", "bold")}${body}</svg>`;
})();

const decorated = (() => {
  const lines = Array.from({ length: 24 }, (_, i) => `<path d="M${(i * 53) % 400} ${85 + ((i * 37) % 170)} L${(i * 91) % 400} ${90 + ((i * 61) % 450)} L${(i * 17) % 420} ${540 - ((i * 23) % 400)}" stroke="#f4f8f5" stroke-width="1.5" fill="none"/>`).join("");
  const details = ["Terceros Produbanco", "Comprobante Nro. 123000001", "Para: Empresa Ejemplo", "De: Cliente Ejemplo S.A.S."].map((value, i) => text(44, 307 + i * 24, value, 15)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="438" height="420"><rect width="438" height="420" fill="#fff"/>${text(155, 45, "Produbanco", 22, "start", "#1b5e3b", "bold")}<rect x="20" y="85" width="390" height="180" fill="#e6efe9"/>${lines}${text(219, 135, "Transferencia exitosa", 17, "middle", "#1b7a4b", "bold")}${text(219, 178, "$198.38", 28, "middle", "#333", "bold")}${text(219, 237, "Martes 20 Oct. 2026 - 09:14 pm", 15, "middle")}${details}</svg>`;
})();

const dark = `<svg xmlns="http://www.w3.org/2000/svg" width="375" height="300"><rect width="375" height="300" fill="#111"/>${text(187, 40, "BANCO PICHINCHA", 17, "middle", "#eee", "bold")}${text(187, 110, "$ 245,10", 32, "middle", "#fff", "bold")}${text(187, 160, "El 09 de noviembre de 2026", 14, "middle", "#ddd")}${text(30, 220, "N. de comprobante 169000001", 14, "start", "#ddd")}</svg>`;

const jpeg = (svg: string) => sharp(Buffer.from(svg)).jpeg({ quality: 75 }).toBuffer();

function pdf(lines: string[], image?: { data: Buffer; width: number; height: number }) {
  const content = image
    ? `q ${image.width} 0 0 ${image.height} 0 0 cm /I Do Q`
    : `BT /F 14 Tf 40 250 Td ${lines.map((line) => `(${line}) Tj 0 -24 Td`).join(" ")} ET`;
  const box = image ? `0 0 ${image.width} ${image.height}` : "0 0 400 300";
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    `<</Type/Page/Parent 2 0 R/MediaBox[${box}]/Contents 4 0 R/Resources<<${image ? "/XObject<</I 5 0 R>>" : "/Font<</F 5 0 R>>"}>>>>`,
    `<</Length ${content.length}>>stream\n${content}\nendstream`,
    image
      ? `<</Type/XObject/Subtype/Image/Width ${image.width}/Height ${image.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${image.data.length}>>stream\n${image.data.toString("latin1")}\nendstream`
      : "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((value, index) => { const at = body.length; body += `${index + 1} 0 obj${value}endobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(body, "latin1");
}

describe("TesseractOcrProcessor", () => {
  const processor = new TesseractOcrProcessor();
  afterAll(() => processor.onModuleDestroy());
  const read = async (buffer: Buffer, mimeType: "image/jpeg" | "application/pdf" = "image/jpeg") => {
    const result = await processor.process({ originalName: "comprobante", mimeType, size: buffer.length, buffer });
    return { amount: result.detectedAmounts[0] ?? null, date: result.transactionDate?.slice(0, 10) ?? null, bank: result.bank, reference: result.bankReference };
  };

  it("lee una tabla de banca web con letra diminuta (antes, solo el título)", async () => {
    expect(await read(await jpeg(table))).toEqual({ amount: 1000, date: "2026-11-23", bank: null, reference: "71000001" });
  }, 60_000);

  it("lee el monto sobre un fondo decorado (antes se lo saltaba)", async () => {
    expect(await read(await jpeg(decorated))).toEqual({ amount: 198.38, date: "2026-10-20", bank: "PRODUBANCO", reference: "123000001" });
  }, 60_000);

  it("lee una captura en modo oscuro", async () => {
    expect(await read(await jpeg(dark))).toEqual({ amount: 245.1, date: "2026-11-09", bank: "BANCO PICHINCHA", reference: "169000001" });
  }, 60_000);

  it("dos comprobantes a la vez no se mezclan", async () => {
    const [first, second] = await Promise.all([read(await jpeg(decorated)), read(await jpeg(dark))]);
    expect([first.amount, second.amount]).toEqual([198.38, 245.1]);
  }, 60_000);

  it("lee el PDF que genera la app del banco", async () => {
    const buffer = pdf(["Transferencia exitosa", "$147.00", "Jueves 05 Nov. 2026 - 09:20 am", "Comprobante Nro. 808000000001", "De: Empresa Ejemplo"]);
    expect(await read(buffer, "application/pdf")).toEqual({ amount: 147, date: "2026-11-05", bank: null, reference: "808000000001" });
  }, 60_000);

  it("lee un PDF escaneado, que no lleva texto", async () => {
    const buffer = pdf([], { data: await jpeg(decorated), width: 438, height: 420 });
    expect((await read(buffer, "application/pdf")).amount).toBe(198.38);
  }, 60_000);

  it("un archivo dañado falla con un motivo y no impide leer el siguiente", async () => {
    await expect(read(Buffer.from("no es una imagen"))).rejects.toThrow("no pudo leerse automaticamente");
    await expect(read(Buffer.from("no es un pdf"), "application/pdf")).rejects.toThrow("no pudo leerse automaticamente");
    expect((await read(await jpeg(dark))).amount).toBe(245.1);
  }, 60_000);
});
