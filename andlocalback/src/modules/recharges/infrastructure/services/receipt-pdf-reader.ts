/* Un comprobante tiene una o dos páginas; más es otro documento. */
const MAX_PAGES = 5;
const MIN_TEXT_LENGTH = 20;
const PAGE_WIDTH = 1600;

export type PdfContent =
  | Readonly<{ kind: "text"; text: string }>
  /** Un escaneo no lleva texto: su primera página se lee como una imagen. */
  | Readonly<{ kind: "image"; image: Buffer }>;

export async function readReceiptPdf(buffer: Buffer): Promise<PdfContent> {
  // Se carga al usarla: trae un componente nativo que no debe poder impedir el arranque de la API.
  const { PDFParse } = await import("pdf-parse");
  // isEvalSupported: un PDF de un tercero no debe poder generar código.
  const parser = new PDFParse({ data: new Uint8Array(buffer), isEvalSupported: false });
  try {
    const { total } = await parser.getInfo();
    if (total > MAX_PAGES) throw new Error("el PDF tiene demasiadas páginas para ser un comprobante");
    const text = (await parser.getText({ pageJoiner: "" })).text.trim();
    if (text.length >= MIN_TEXT_LENGTH) return { kind: "text", text };
    const { pages } = await parser.getScreenshot({ first: 1, desiredWidth: PAGE_WIDTH, imageDataUrl: false });
    if (!pages[0]) throw new Error("el PDF no tiene páginas");
    return { kind: "image", image: Buffer.from(pages[0].data) };
  } finally {
    await parser.destroy();
  }
}
