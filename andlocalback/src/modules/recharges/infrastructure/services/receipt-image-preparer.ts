/* Los comprobantes que llegan por WhatsApp miden 375–800 px de ancho: la letra
   queda por debajo de lo que Tesseract distingue. */
const SMALL_WIDTH = 1200;
const TARGET_WIDTH = 1600;
/* Tope contra imágenes que al descomprimirse agotarían la memoria. */
const MAX_INPUT_PIXELS = 40_000_000;
const DARK_MEAN = 100;

/** Deja la imagen como mejor la lee el OCR: derecha, en grises, contrastada, ampliada y con letra oscura sobre fondo claro. */
export async function prepareReceiptImage(buffer: Buffer): Promise<Buffer> {
  // Se carga al usarla: es nativa, y si no cargara en el servidor fallaría esta lectura y no el arranque de la API.
  const { default: sharp } = await import("sharp");
  const upright = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .flatten({ background: "#ffffff" })
    .grayscale()
    .png()
    .toBuffer({ resolveWithObject: true });
  const { channels } = await sharp(upright.data).stats();

  let image = sharp(upright.data);
  if (channels[0].mean < DARK_MEAN) image = image.negate({ alpha: false });
  if (upright.info.width < SMALL_WIDTH) image = image.resize({ width: TARGET_WIDTH });
  return image.normalise().png().toBuffer();
}
