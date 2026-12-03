import { apiErrorMessage } from "./api-error";
import { authenticatedFetch } from "./auth-api";

const apiUrl = "/api/v1";

export const avatarAccept = "image/png,image/jpeg,image/webp";
const maxBytes = 2 * 1024 * 1024;

/* El backend vuelve a comprobarlo; aquí se avisa antes de subir. */
export function avatarFileProblem(file: File): string | null {
  if (!avatarAccept.split(",").includes(file.type)) return "La imagen debe ser JPG, PNG o WEBP.";
  if (file.size > maxBytes) return "La imagen supera el límite de 2 MB.";
  return null;
}

async function assertOk(response: Response, fallback: string) {
  if (response.ok) return response;
  throw new Error(apiErrorMessage(response, await response.json().catch(() => null), fallback));
}

/* null: todavía no tiene imagen y se muestran sus iniciales. */
export async function fetchMyAvatar(): Promise<Blob | null> {
  const response = await assertOk(await authenticatedFetch(`${apiUrl}/me/avatar`, { cache: "no-store" }), "No fue posible cargar tu imagen");
  return response.status === 204 ? null : response.blob();
}

export async function uploadMyAvatar(file: File): Promise<void> {
  const body = new FormData();
  body.append("avatar", file);
  await assertOk(await authenticatedFetch(`${apiUrl}/me/avatar`, { method: "PUT", body }), "No fue posible guardar la imagen");
}

export async function removeMyAvatar(): Promise<void> {
  await assertOk(await authenticatedFetch(`${apiUrl}/me/avatar`, { method: "DELETE" }), "No fue posible quitar la imagen");
}
