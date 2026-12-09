import { ManagerScope } from "../../../../common/access/manager-scope";
import { ClientProfileInput } from "../../domain/client-profile";
import { AdminClientView } from "./client-admin.repository";
import { PreparedCredentials } from "./client-credentials.port";

/* Empresa: varias sucursales (clientes) con un mismo acceso. Cada sucursal
   sigue siendo un cliente entero, con su tipo de cuenta, su crédito, sus
   plataformas y su gestor. */
export type CompanyView = {
  id: string;
  name: string;
  /* El correo con el que entra la persona de la empresa; null si no tiene. */
  accessUsername: string | null;
  /* Si quien consulta alcanza todas sus sucursales. Un gestor con solo
     algunas la ve, pero no cambia su nombre, su acceso ni su contraseña:
     eso afecta también a las sucursales de otra cartera. Se cuenta con el
     alcance de la autoridad (scopeFor): un filtro como «sin asignar» no debe
     llegar aquí, o un admin quedaría sin poder cambiarla. */
  manageable: boolean;
  createdAt: string;
  /* Las que alcanza quien consulta, la más antigua primero. */
  branches: AdminClientView[];
};

export type CompanyChanges = Readonly<{ name?: string; accessUsername?: string }>;

export interface CompanyRepository {
  /* Empresa, sucursales, usuario y membresías en una sola transacción: o nace
     todo o no nace nada. */
  create(name: string, branches: readonly ClientProfileInput[], credentials: Pick<PreparedCredentials, "username" | "passwordHash">, managerId: string | null): Promise<CompanyView>;
  /* El cliente pasa a ser la primera sucursal y conserva su acceso. null si
     el cliente no existe. */
  convert(clientId: string, name: string, branchName?: string): Promise<CompanyView | null>;
  /* La sucursal nueva la ve quien ya entra a la empresa: no hay acceso nuevo. */
  addBranch(companyId: string, profile: ClientProfileInput, managerId: string | null): Promise<AdminClientView>;
  /* Visible si alguna de sus sucursales lo es. */
  findById(companyId: string, scope: ManagerScope): Promise<CompanyView | null>;
  /* false si la empresa no existe. */
  update(companyId: string, changes: CompanyChanges): Promise<boolean>;
  /* Como en un cliente: otra clave, cambio obligatorio y sesiones cortadas.
     false si ese usuario ya no es el acceso de la empresa. */
  resetPassword(companyId: string, username: string, passwordHash: string): Promise<boolean>;
}

export const COMPANY_REPOSITORY = Symbol("COMPANY_REPOSITORY");
