import { ApplicationError } from "../../../common/errors/application.error";
import { AvatarImageProcessor } from "../application/ports/avatar.ports";

const SIZE = 256;
/* Lado del mayor cuadrado que cabe en el círculo: un logo entra entero. */
const LOGO_SIZE = 180;
const MAX_INPUT_PIXELS = 40_000_000;
const transparent = { r: 255, g: 255, b: 255, alpha: 0 };

export class SharpAvatarImageProcessor implements AvatarImageProcessor {
  async process(image: Buffer): Promise<Buffer> {
    // Se carga al usarla: es nativa y no debe poder impedir el arranque de la API.
    const { default: sharp } = await import("sharp");
    try {
      const upright = await sharp(image, { limitInputPixels: MAX_INPUT_PIXELS }).rotate().png().toBuffer();
      const { isOpaque } = await sharp(upright).stats();
      /* Con fondo transparente es un logo: se ve completo. Lo demás se trata
         como foto y se recorta al centro. */
      const square = isOpaque
        ? sharp(upright).resize(SIZE, SIZE, { fit: "cover" })
        : sharp(upright).resize(LOGO_SIZE, LOGO_SIZE, { fit: "contain", background: transparent })
          .extend({ top: 38, bottom: 38, left: 38, right: 38, background: transparent });
      // Sin withMetadata(), sharp no copia los datos ocultos de la foto.
      return await square.webp({ quality: 82 }).toBuffer();
    } catch {
      throw new ApplicationError("AVATAR_INVALID", "No pudimos leer esa imagen. Prueba con otra");
    }
  }
}
