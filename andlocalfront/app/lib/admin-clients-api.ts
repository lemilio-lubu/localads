import { apiErrorMessage } from "./api-error";
import { authenticatedFetch } from "./auth-api";

export type AdminPlatform = "META" | "GOOGLE" | "TIKTOK";
export type AdminAccountType = "PREPAGO" | "POSTPAGO";

export type AdminClient = {
  id: string;
  name: string;
  email: string;
  ruc: string | null;
  /* Opcionales: Migo los pide para dar de alta al cliente en la factura. */
  address: string | null;
  phone: string | null;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  /* Gestor responsable. `null` es la bandeja de sin asignar que reparte el
     admin desde la pantalla de equipo. */
  manager: { id: string; username: string } | null;
  /* La empresa de la que es sucursal; null en un cliente suelto. */
  /* branches: todas las sucursales de la empresa, también las de otra cartera. */
  company: { id: string; name: string; branches: number } | null;
  platformsVersion: number;
  account: {
    id: string;
    type: AdminAccountType;
    status: "ACTIVE" | "INACTIVE";
    creditDays: number;
    creditLimit: number;
    platforms: AdminPlatform[];
  };
  /* Vencimiento del pago abierto más antiguo; null si no debe nada. */
  nextDueDate: string | null;
  totalRecharged: number;
};

/* La ficha añade el reparto por plataforma en dinero solicitado (sin
   recargas rechazadas), que el listado no trae. */
export type AdminClientDetail = AdminClient & { platformSummary: { platform: AdminPlatform; requested: number; operations: number }[] };

export type SaveAdminClient = {
  name: string;
  email: string;
  ruc: string;
  /* Vacío borra el dato. */
  address: string;
  phone: string;
  accountType: AdminAccountType;
  platforms: AdminPlatform[];
  creditDays: number;
  creditLimit: number;
  /* Solo lo aplica un admin. Un gestor se asigna a sí mismo desde el token y
     el backend ignora lo que venga aquí. */
  managerId?: string | null;
};

/* Crear un cliente crea también su acceso: la clave temporal viaja una sola
   vez, en esta respuesta, y no vuelve a salir por ningún GET. */
export type AdminClientWithCredentials = AdminClient & { credentials: { username: string; temporaryPassword: string } };

const apiUrl = "/api/v1";

async function request<T>(path: string, init?: RequestInit) {
  const response = await authenticatedFetch(`${apiUrl}${path}`, init);
  const payload = await response.json().catch(() => null) as T | { message?: string } | null;
  if (!response.ok) {
    throw new Error(apiErrorMessage(response, payload, "No fue posible completar la operación"));
  }
  return payload as T;
}

/* `owner=unassigned` es el cubo de clientes sin gestor, resuelto en el
   servidor. Antes se filtraba el array ya cargado, que con mas de una pagina
   miente: la cuenta era la de lo traido, no la de lo que hay. */
export function getAdminClients(owner?: "unassigned") {
  const query = owner ? `?owner=${owner}` : "";
  return request<AdminClient[]>(`/admin/clients${query}`, { cache: "no-store" });
}

/* Días de crédito que se pueden facturar: los plazos de pago creados en
   Migo. null cuando no hay restricción (emisor simulado o Migo sin responder). */
export function getCreditTermOptions() {
  return request<{ days: number[] | null }>("/admin/clients/credit-terms", { cache: "no-store" });
}

export function getAdminClientDetail(id: string) {
  return request<AdminClientDetail>(`/admin/clients/${encodeURIComponent(id)}`, { cache: "no-store" });
}

export function createAdminClient(input: SaveAdminClient) {
  return request<AdminClientWithCredentials>("/admin/clients", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
}

export function updateAdminClient(id: string, input: Partial<SaveAdminClient> & { status?: AdminClient["status"]; expectedPlatformsVersion?: number }) {
  return request<AdminClient>(`/admin/clients/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
}

/* La clave anterior deja de servir en el acto; la nueva llega una sola vez. */
export function resetAdminClientPassword(id: string) {
  return request<AdminClientWithCredentials>(`/admin/clients/${id}/password-reset`, { method: "POST" });
}

export function deactivateAdminClient(id: string) {
  return request<AdminClient>(`/admin/clients/${id}`, { method: "DELETE" });
}
