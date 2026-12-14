import { apiErrorMessage } from "./api-error";
/* Tres roles. GESTOR comparte el portal administrativo con ADMIN; lo que los
   separa es el alcance de los datos, que decide el backend.
   `mustChangePassword` viene del login: con una clave temporal sin cambiar, el
   backend responde PASSWORD_CHANGE_REQUIRED en todo lo demás. */
/* `username` es la credencial (el correo de un cliente); `displayName` es lo que se muestra: su nombre o razón social, o el usuario del equipo. */
export type AuthUser = { userId: string; username: string; displayName: string; role: "CLIENT" | "GESTOR" | "ADMIN"; clientId: string | null; accountId: string | null; accountType: "PREPAGO" | "POSTPAGO" | null; mustChangePassword?: boolean };
type AuthResponse = { accessToken: string; expiresIn: number; user: AuthUser };
/* Con el doble factor activo, el login no abre sesión: devuelve un reto de 5
   minutos para el paso del código. Sin él entra; activarlo es opcional y se
   hace desde «Mi cuenta». */
export type MfaStep = { kind: "mfa"; challengeToken: string };
export type LoginResult = { kind: "session"; user: AuthUser } | MfaStep;
type LoginResponse = AuthResponse | { mfaRequired: true; challengeToken: string };
/* `recoveryCodesLeft` llega cuando se entró gastando un código de recuperación. */
export type MfaResult = { user: AuthUser; recoveryCodesLeft?: number };
type MfaResponse = AuthResponse & { recoveryCodesLeft?: number };

const apiUrl = "/api/v1";
let accessToken: string | null = null; let currentUser: AuthUser | null = null; let refreshPromise: Promise<AuthUser | null> | null = null;

async function payload<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as T | { message?: string | string[] } | null;
  if (!response.ok) throw new Error(apiErrorMessage(response, body, "No fue posible autenticar la sesión"));
  return body as T;
}
function accept(result: AuthResponse) { accessToken = result.accessToken; currentUser = result.user; return result.user; }

const postJson = (path: string, body: object) => fetch(`${apiUrl}${path}`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function login(username: string, password: string): Promise<LoginResult> {
  const result = await payload<LoginResponse>(await postJson("/auth/login", { username, password }));
  if ("mfaRequired" in result) return { kind: "mfa", challengeToken: result.challengeToken };
  return { kind: "session", user: accept(result) };
}

function acceptMfa(result: MfaResponse): MfaResult {
  return { user: accept(result), recoveryCodesLeft: result.recoveryCodesLeft };
}

/* Acepta el código de la app o uno de recuperación. */
export async function verifyMfa(challengeToken: string, code: string) {
  return acceptMfa(await payload<MfaResponse>(await postJson("/auth/mfa/verify", { challengeToken, code })));
}

const authedJson = (path: string, body?: object) => authenticatedFetch(`${apiUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });

export async function getMfaStatus() {
  return payload<{ enabled: boolean; recoveryCodesLeft: number }>(await authenticatedFetch(`${apiUrl}/auth/mfa`));
}

/* El secreto llega una vez para pintarlo en el QR; no se guarda en el navegador. */
export async function startMfaEnrollment() {
  return payload<{ secret: string; otpauthUri: string }>(await authedJson("/auth/mfa/enroll"));
}

/* Los códigos de recuperación llegan aquí y en ningún otro sitio. */
export async function confirmMfaEnrollment(code: string) {
  return payload<{ recoveryCodes: string[] }>(await authedJson("/auth/mfa/enroll/confirm", { code }));
}

export async function disableMfa(password: string, code: string) {
  return payload<{ enabled: false }>(await authedJson("/auth/mfa/disable", { password, code }));
}

export function refreshSession(): Promise<AuthUser | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = fetch(`${apiUrl}/auth/refresh`, { method: "POST", credentials: "include" }).then(async (response) => response.ok ? accept(await payload<AuthResponse>(response)) : null).catch(() => null).finally(() => { refreshPromise = null; });
  return refreshPromise;
}

export async function logout() {
  await fetch(`${apiUrl}/auth/logout`, { method: "POST", credentials: "include" }).catch(() => undefined);
  accessToken = null; currentUser = null;
}

/* Cambiar la contraseña revoca las sesiones abiertas: el backend deja el
   refresh sin valor, así que después hay que volver a entrar. Por eso se
   limpia el estado en memoria aquí mismo. */
export async function changePassword(currentPassword: string, newPassword: string) {
  const response = await authenticatedFetch(`${apiUrl}/auth/password`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  await payload<{ success: boolean }>(response);
  accessToken = null; currentUser = null;
}

/* La ruta de destino según el rol, en un solo sitio: la usaban el login y
   ahora también el cambio de contraseña, y divergían. */
export function homeFor(user: AuthUser) {
  if (user.mustChangePassword) return "/cambiar-contrasena";
  if (user.role === "ADMIN" || user.role === "GESTOR") return "/admin/clientes";
  return user.accountType === "POSTPAGO" ? "/flex" : "/prepago";
}

export const getCurrentUser = () => currentUser;
export const getAccessToken = () => accessToken;

/* Los archivos privados piden el token: no sirven en un <img src> directo.
   Se descargan como blob y quien los muestre crea (y revoca) su URL local. */
export async function fetchAuthenticatedFile(url: string): Promise<Blob> {
  const response = await authenticatedFetch(url);
  if (!response.ok) throw new Error("No fue posible abrir el archivo");
  return response.blob();
}

export async function openAuthenticatedFile(url: string) {
  const objectUrl = URL.createObjectURL(await fetchAuthenticatedFile(url));
  window.open(objectUrl, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export class DownloadError extends Error {
  constructor(message: string, readonly code: string | null) {
    super(message);
  }
}

export async function downloadAuthenticatedFile(url: string, fallbackName: string, failure: string) {
  const response = await authenticatedFetch(url, { cache: "no-store" });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const code = payload && typeof payload === "object" && typeof (payload as { code?: unknown }).code === "string" ? (payload as { code: string }).code : null;
    throw new DownloadError(apiErrorMessage(response, payload, failure), code);
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = attachmentName(response.headers.get("Content-Disposition")) ?? fallbackName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export function attachmentName(disposition: string | null): string | null {
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

export async function authenticatedFetch(input: string, init: RequestInit = {}) {
  if (!accessToken && !(await refreshSession())) return new Response(JSON.stringify({ message: "Debes iniciar sesión" }), { status: 401, headers: { "Content-Type": "application/json" } });
  const headers = new Headers(init.headers); headers.set("Authorization", `Bearer ${accessToken}`);
  let response = await fetch(input, { ...init, headers, credentials: "include" });
  if (response.status === 401 && await refreshSession()) { headers.set("Authorization", `Bearer ${accessToken}`); response = await fetch(input, { ...init, headers, credentials: "include" }); }
  return response;
}
