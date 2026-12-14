import type { AdminClient } from "../app/lib/admin-clients-api";
import type { AdminCompany } from "../app/lib/admin-companies-api";
import type { AuthUser } from "../app/lib/auth-api";
import type { TeamMember, TeamMemberDetail } from "../app/lib/team-api";

/* Datos de ejemplo de clientes, empresas, equipo y cuenta propia, con la forma
   real de la API. Cada prueba cambia solo lo que le importa. */

/* RUC válidos: sociedad (tercer dígito 9) y persona natural (cédula válida). */
export const rucSociedad = "1790011674001";
export const rucPersona = "1710034065001";

export function adminClient(overrides: Partial<AdminClient> = {}): AdminClient {
  return {
    id: "c1", name: "Migo Norte", email: "facturas@migo.ec", ruc: rucSociedad, address: "Av. Amazonas N35-17", phone: "0991234567",
    status: "ACTIVE", createdAt: "2026-11-01T15:00:00.000Z", manager: { id: "g1", username: "ana@and.ec" }, company: null, platformsVersion: 3,
    account: { id: "a1", type: "PREPAGO", status: "ACTIVE", creditDays: 0, creditLimit: 0, platforms: ["META", "GOOGLE"] },
    nextDueDate: null, totalRecharged: 0,
    ...overrides,
  };
}

export function adminCompany(overrides: Partial<AdminCompany> = {}): AdminCompany {
  return {
    id: "e1", name: "Bogati", legalName: "Comercial Bogati S.A.", accessUsername: "dueno@bogati.ec", manageable: true, createdAt: "2026-11-01T15:00:00.000Z",
    branches: [adminClient({ id: "b1", name: "Bogati Norte" }), adminClient({ id: "b2", name: "Bogati Sur" })],
    ...overrides,
  };
}

export function teamMember(overrides: Partial<TeamMember> = {}): TeamMember {
  return {
    id: "g1", username: "ana@and.ec", name: "Ana Torres", role: "GESTOR", status: "ACTIVE", mustChangePassword: false, mfaEnabled: false,
    createdAt: "2026-10-01T15:00:00.000Z", metrics: { clients: 2, sales: 5 },
    ...overrides,
  };
}

export function teamMemberDetail(overrides: Partial<TeamMemberDetail> = {}): TeamMemberDetail {
  return {
    ...teamMember(),
    clients: [{ id: "c1", name: "Migo Norte", status: "ACTIVE" }, { id: "c2", name: "Migo Sur", status: "INACTIVE" }],
    sales: [{ id: "s1", code: "TX-9", clientId: "c1", clientName: "Migo Norte", pautaAmount: 100, totalAmount: 119.04, createdAt: "2026-12-10T15:00:00.000Z" }],
    ...overrides,
  };
}

export function authUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    userId: "u1", username: "admin@and.ec", displayName: "Lucía Admin", role: "ADMIN", clientId: null, accountId: null, accountType: null, mustChangePassword: false,
    ...overrides,
  };
}
