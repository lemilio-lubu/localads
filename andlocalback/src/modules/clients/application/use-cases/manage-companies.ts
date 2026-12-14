import { ManagerScope } from "../../../../common/access/manager-scope";
import { SecurityAuditLog } from "../../../../common/audit/security-audit.port";
import { ApplicationError } from "../../../../common/errors/application.error";
import { ClientProfileInput } from "../../domain/client-profile";
import { ClientAdminRepository } from "../ports/client-admin.repository";
import { ClientCredentialsIssuer } from "../ports/client-credentials.port";
import { CompanyRepository } from "../ports/company.repository";
import { ANY_CREDIT_DAYS, CreditTermsCatalog } from "../ports/credit-terms.port";
import { NewClientProfiles } from "./new-client-profiles";

/* Tope de sucursales por formulario: el alta es una sola transacción, y una
   empresa con más se completa con «añadir sucursal». */
export const MAX_BRANCHES_PER_COMPANY_FORM = 20;

export type NewCompany = Readonly<{ name: string; legalName: string; accessEmail: string; branches: readonly ClientProfileInput[] }>;

/* Empresas: varias sucursales con un mismo acceso (multicuenta, fase 2).
   Mismo alcance que los clientes: el admin sobre todas, el gestor ve las que
   tienen alguna sucursal suya. Lo que es de la empresa entera (nombre,
   correo de acceso, contraseña) solo lo cambia si todas son suyas: la misma
   regla que las transferencias de varias sucursales. */
export class ManageCompanies {
  private readonly newProfiles: NewClientProfiles;

  constructor(
    private readonly companies: CompanyRepository,
    private readonly clients: ClientAdminRepository,
    private readonly credentials: ClientCredentialsIssuer,
    private readonly audit: SecurityAuditLog,
    creditTerms: CreditTermsCatalog = ANY_CREDIT_DAYS,
  ) {
    this.newProfiles = new NewClientProfiles(creditTerms);
  }

  /* Fuera del alcance responde 404, igual que una inexistente. */
  async get(id: string, scope: ManagerScope) {
    const company = await this.companies.findById(id, scope);
    if (!company) throw new ApplicationError("COMPANY_NOT_FOUND", "La empresa no existe", 404);
    return company;
  }

  /* Empresa y sucursales de una vez. Un gestor se queda con todas; un admin
     elige gestor o las deja sin asignar, como en el alta de un cliente. La
     clave temporal sale en claro solo aquí. */
  async create(input: NewCompany, scope: ManagerScope, requestedManagerId?: string | null) {
    const names = { name: companyName(input.name), legalName: legalName(input.legalName) };
    if (!input.branches.length) throw new ApplicationError("COMPANY_WITHOUT_BRANCHES", "Añade al menos una sucursal", 400);
    if (input.branches.length > MAX_BRANCHES_PER_COMPANY_FORM) throw new ApplicationError("TOO_MANY_BRANCHES", `Como mucho ${MAX_BRANCHES_PER_COMPANY_FORM} sucursales a la vez. Añade el resto después desde la empresa.`, 400);
    const branches = [];
    for (const branch of input.branches) branches.push(await this.newProfiles.prepare(branch));
    const managerId = scope.managerId ?? (requestedManagerId?.trim() || null);
    const { username, temporaryPassword, passwordHash } = await this.credentials.prepare(input.accessEmail);
    const company = await this.companies.create(names, branches, { username, passwordHash }, managerId);
    await this.audit.record({ action: "COMPANY_CREATED", outcome: "SUCCESS", target: { type: "COMPANY", id: company.id }, detail: { branches: company.branches.length, managerId } });
    for (const branch of company.branches) {
      await this.audit.record({ action: "CLIENT_CREATED", outcome: "SUCCESS", target: { type: "CLIENT", id: branch.id }, detail: { accountType: branch.account.type, managerId, companyId: company.id } });
    }
    return { ...company, credentials: { username, temporaryPassword } };
  }

  /* El cliente pasa a ser la primera sucursal y sigue entrando con su acceso. */
  async convert(clientId: string, input: Readonly<{ name: string; legalName: string; branchName?: string }>, scope: ManagerScope) {
    const client = await this.clients.findById(clientId, scope);
    if (!client) throw new ApplicationError("CLIENT_NOT_FOUND", "El cliente no existe", 404);
    const company = await this.companies.convert(clientId, { name: companyName(input.name), legalName: legalName(input.legalName) }, input.branchName);
    if (!company) throw new ApplicationError("CLIENT_NOT_FOUND", "El cliente no existe", 404);
    await this.audit.record({ action: "COMPANY_CREATED", outcome: "SUCCESS", target: { type: "COMPANY", id: company.id }, detail: { branches: 1, fromClientId: clientId } });
    return company;
  }

  /* Sin acceso nuevo: la sucursal la ve quien ya entra a la empresa. */
  async addBranch(companyId: string, profile: ClientProfileInput, scope: ManagerScope, requestedManagerId?: string | null) {
    await this.get(companyId, scope);
    const input = await this.newProfiles.prepare(profile);
    const managerId = scope.managerId ?? (requestedManagerId?.trim() || null);
    const branch = await this.companies.addBranch(companyId, input, managerId);
    await this.audit.record({ action: "COMPANY_BRANCH_ADDED", outcome: "SUCCESS", target: { type: "COMPANY", id: companyId }, detail: { clientId: branch.id } });
    await this.audit.record({ action: "CLIENT_CREATED", outcome: "SUCCESS", target: { type: "CLIENT", id: branch.id }, detail: { accountType: branch.account.type, managerId, companyId } });
    return branch;
  }

  /* Lo que afecta a toda la empresa: sin todas sus sucursales, solo un admin. */
  private async manage(id: string, scope: ManagerScope) {
    const company = await this.get(id, scope);
    if (!company.manageable) throw new ApplicationError("COMPANY_NOT_IN_PORTFOLIO", "Esta empresa tiene sucursales de otra cartera: solo un admin puede cambiar su nombre, su acceso o su contraseña", 403);
    return company;
  }

  /* Nombre, razón social y correo con el que entra su persona. */
  async update(companyId: string, changes: Readonly<{ name?: string; legalName?: string; accessEmail?: string }>, scope: ManagerScope) {
    await this.manage(companyId, scope);
    const found = await this.companies.update(companyId, {
      ...(changes.name !== undefined && { name: companyName(changes.name) }),
      ...(changes.legalName !== undefined && { legalName: legalName(changes.legalName) }),
      ...(changes.accessEmail !== undefined && { accessUsername: changes.accessEmail }),
    });
    if (!found) throw new ApplicationError("COMPANY_NOT_FOUND", "La empresa no existe", 404);
    const fields = (["name", "legalName", "accessEmail"] as const).filter((field) => changes[field] !== undefined);
    if (fields.length) await this.audit.record({ action: "COMPANY_UPDATED", outcome: "SUCCESS", target: { type: "COMPANY", id: companyId }, detail: { fields } });
    return this.get(companyId, scope);
  }

  async resetPassword(companyId: string, scope: ManagerScope) {
    const company = await this.manage(companyId, scope);
    if (!company.accessUsername) throw new ApplicationError("COMPANY_LOGIN_NOT_FOUND", "La empresa no tiene acceso al portal", 409);
    const { username, temporaryPassword, passwordHash } = await this.credentials.issue(company.accessUsername);
    if (!(await this.companies.resetPassword(companyId, username, passwordHash))) throw new ApplicationError("COMPANY_LOGIN_NOT_FOUND", "La empresa no tiene acceso al portal", 409);
    await this.audit.record({ action: "COMPANY_PASSWORD_RESET", outcome: "SUCCESS", target: { type: "COMPANY", id: companyId } });
    return { ...company, credentials: { username, temporaryPassword } };
  }
}

function companyName(value: string) {
  const name = value.trim();
  if (name.length < 2 || name.length > 80) throw new ApplicationError("INVALID_COMPANY_NAME", "El nombre de la empresa debe tener entre 2 y 80 caracteres", 400);
  return name;
}

/* La del SRI admite hasta 300 caracteres. */
function legalName(value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 300) throw new ApplicationError("INVALID_LEGAL_NAME", "La razón social debe tener entre 2 y 300 caracteres", 400);
  return name;
}
