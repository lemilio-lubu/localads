import { apiErrorMessage } from "./api-error";
import { authenticatedFetch } from "./auth-api";
import type { AdminClient, SaveAdminClient } from "./admin-clients-api";

/* Empresa: varias sucursales con una sola persona que entra a todas. Cada
   sucursal es un cliente entero, con su cuenta, su crédito y su gestor. */
export type AdminCompany = {
  id: string;
  name: string;
  /* Razón social del RUC que comparten sus sucursales: a este nombre salen
     sus facturas. */
  legalName: string;
  /* El correo con el que entra la persona de la empresa. */
  accessUsername: string | null;
  /* Si quien la ve alcanza todas sus sucursales; si no, no puede cambiar su
     nombre, su acceso ni su contraseña (solo un admin). */
  manageable: boolean;
  createdAt: string;
  branches: AdminClient[];
};

/* Una sucursal se da de alta con los datos de un cliente, sin gestor (va en
   la empresa) ni acceso (es el de la empresa). */
export type SaveCompanyBranch = Omit<SaveAdminClient, "managerId">;

export type AdminCompanyWithCredentials = AdminCompany & { credentials: { username: string; temporaryPassword: string } };

const apiUrl = "/api/v1";
const json = { "Content-Type": "application/json" };

/* Un error que dice dónde está: en el alta, la sucursal y el campo que
   chocan con otro cliente ({ branch: 1, field: "ruc" }). */
export class CompanyRequestError extends Error {
  constructor(message: string, readonly details: Readonly<{ branch?: number; field?: string }> | null) { super(message); }
}

async function request<T>(path: string, init?: RequestInit) {
  const response = await authenticatedFetch(`${apiUrl}${path}`, init);
  const payload = await response.json().catch(() => null) as T | { message?: string; details?: { branch?: number; field?: string } } | null;
  if (!response.ok) {
    const details = payload && typeof payload === "object" && "details" in payload ? payload.details ?? null : null;
    throw new CompanyRequestError(apiErrorMessage(response, payload, "No fue posible completar la operación"), details);
  }
  return payload as T;
}

/* La clave temporal del acceso viaja una sola vez, en esta respuesta. */
export function createAdminCompany(input: { name: string; legalName: string; accessEmail: string; branches: SaveCompanyBranch[]; managerId?: string | null }) {
  return request<AdminCompanyWithCredentials>("/admin/companies", { method: "POST", headers: json, body: JSON.stringify(input) });
}

export function getAdminCompany(id: string) {
  return request<AdminCompany>(`/admin/companies/${encodeURIComponent(id)}`, { cache: "no-store" });
}

/* El cliente pasa a ser la primera sucursal y sigue entrando con su acceso. */
export function convertToCompany(input: { clientId: string; name: string; legalName: string; branchName?: string }) {
  return request<AdminCompany>("/admin/companies/from-client", { method: "POST", headers: json, body: JSON.stringify(input) });
}

/* Sin acceso nuevo: la ve al instante quien ya entra a la empresa. */
export function addCompanyBranch(companyId: string, input: SaveAdminClient) {
  return request<AdminClient>(`/admin/companies/${encodeURIComponent(companyId)}/branches`, { method: "POST", headers: json, body: JSON.stringify(input) });
}

export function updateAdminCompany(id: string, input: { name?: string; legalName?: string; accessEmail?: string }) {
  return request<AdminCompany>(`/admin/companies/${encodeURIComponent(id)}`, { method: "PATCH", headers: json, body: JSON.stringify(input) });
}

export function resetAdminCompanyPassword(id: string) {
  return request<AdminCompanyWithCredentials>(`/admin/companies/${encodeURIComponent(id)}/password-reset`, { method: "POST" });
}
