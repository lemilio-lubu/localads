import { ApplicationError } from "../../../common/errors/application.error";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/* Se mira el contenido, no el tipo que declara el navegador: así un SVG o un
   HTML con nombre de foto no llega a procesarse. */
function isAllowedImage(bytes: Buffer): boolean {
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp = bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP";
  return jpeg || webp || bytes.subarray(0, 8).equals(png);
}

export function assertAvatarUpload(bytes: Buffer): void {
  if (bytes.length === 0) throw new ApplicationError("AVATAR_REQUIRED", "Elige una imagen");
  if (bytes.length > MAX_AVATAR_BYTES) throw new ApplicationError("AVATAR_TOO_LARGE", "La imagen supera el límite de 2 MB");
  if (!isAllowedImage(bytes)) throw new ApplicationError("AVATAR_INVALID", "La imagen debe ser JPG, PNG o WEBP");
}
