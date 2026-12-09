import { ManagerScope } from "../../../../common/access/manager-scope";
import { ClientProfileInput } from "../../domain/client-profile";
import { PreparedCredentials } from "./client-credentials.port";
import { AccountType, AdvertisingPlatform } from "../../../recharges/domain/recharge.types";

export type AdminClientView = {
  id: string;
  name: string;
  email: string;
  ruc: string | null;
  address: string | null;
  phone: string | null;
  manager: { id: string; username: string } | null;
  /* La empresa de la que es sucursal; null en un cliente suelto. branches
     cuenta todas sus sucursales, también las de otra cartera: el gestor ve
     así que la empresa tiene más de las que le llegan. */
  company: { id: string; name: string; branches: number } | null;
  status: "ACTIVE" | "INACTIVE";
  createdAt: string;
  platformsVersion?: number;
  account: {
    id: string;
    type: AccountType;
    status: "ACTIVE" | "INACTIVE";
    creditDays: number;
    creditLimit: number;
    platforms: AdvertisingPlatform[];
  };
  /* Vencimiento del pago abierto más antiguo; null si no debe nada. */
  nextDueDate: string | null;
  totalRecharged: number;
};

/* Reparto de una plataforma en la ficha del cliente: pauta solicitada en
   recargas no rechazadas y número de operaciones. La participación se mide
   en dinero, no en cuántas recargas incluyen la plataforma. */
export type ClientPlatformSummary = { platform: AdvertisingPlatform; requested: number; operations: number };
export type AdminClientDetailView = AdminClientView & { platformSummary: ClientPlatformSummary[] };

export type UpdateClientInput = Partial<ClientProfileInput> & { status?: "ACTIVE" | "INACTIVE"; expectedPlatformsVersion?: number; administratorId?: string };

export interface ClientAdminRepository {
  /* Cliente, cuenta, pautas y usuario se escriben juntos: un cliente sin
     acceso es un estado que no deberia existir ni un instante. */
  create(input: ClientProfileInput, credentials: Pick<PreparedCredentials, "username" | "passwordHash">, managerId: string | null): Promise<AdminClientView>;
  /* El alcance recorta la consulta en la base, no la respuesta: un cliente
     ajeno no llega nunca al proceso, asi que no puede escaparse por error. */
  list(scope: ManagerScope): Promise<AdminClientView[]>;
  findById(id: string, scope: ManagerScope): Promise<AdminClientView | null>;
  findDetail(id: string, scope: ManagerScope): Promise<AdminClientDetailView | null>;
  update(id: string, input: UpdateClientInput): Promise<AdminClientView | null>;
  deactivate(id: string): Promise<AdminClientView | null>;
  /* null desvincula: el cliente vuelve a la bandeja de sin asignar. Devuelve
     undefined si el gestor propuesto no existe o no esta activo, para que el
     caso de uso lo distinga de un cliente inexistente. */
  assignManager(id: string, managerId: string | null): Promise<AdminClientView | null | undefined>;
  /* El usuario con el que el cliente entra al portal; null si no tiene. */
  findLoginUsername(id: string): Promise<string | null>;
  /* La empresa de la que es sucursal, o null. Una sucursal entra con el
     acceso de la empresa: su clave se restablece desde ahí. */
  companyOf(id: string): Promise<{ id: string; name: string } | null>;
  /* Cambia el hash, vuelve a exigir el cambio de clave y revoca las sesiones
     abiertas, todo junto. false si el usuario ya no existe. */
  resetPassword(id: string, username: string, passwordHash: string): Promise<boolean>;
}

export const CLIENT_ADMIN_REPOSITORY = Symbol("CLIENT_ADMIN_REPOSITORY");
