import { describe, expect, it, vi } from "vitest";
import { AdminClientView, ClientAdminRepository } from "../src/modules/clients/application/ports/client-admin.repository";
import { CompanyRepository, CompanyView } from "../src/modules/clients/application/ports/company.repository";
import { ManageClients } from "../src/modules/clients/application/use-cases/manage-clients";
import { ManageCompanies } from "../src/modules/clients/application/use-cases/manage-companies";
import { validRuc } from "./ruc-fixture";
import { recordingAudit } from "./support/security-audit";

const login = (username: string, sharedWithOtherClients = false) => ({ username, sharedWithOtherClients });
const issuer = () => ({
  prepare: vi.fn(),
  issue: vi.fn().mockImplementation(async (username: string) => ({ username, temporaryPassword: "Abcd2345Wxyz", passwordHash: "scrypt$nuevo$h" })),
});

describe("el caso de uso decide a quién cambiarle el acceso de un cliente", () => {
  const view = (company: AdminClientView["company"] = null) => ({
    id: "c1", name: "Cliente", email: "viejo@example.test", ruc: validRuc(), company,
    account: { type: "PREPAGO", platforms: ["META"], creditDays: 0, creditLimit: 0 },
  }) as unknown as AdminClientView;
  const repository = (logins: ReturnType<typeof login>[], current = view()): ClientAdminRepository => ({
    create: vi.fn(), list: vi.fn(), findDetail: vi.fn(), deactivate: vi.fn(), assignManager: vi.fn(),
    findById: vi.fn().mockResolvedValue(current),
    update: vi.fn().mockResolvedValue(current),
    loginsOf: vi.fn().mockResolvedValue(logins),
    resetPassword: vi.fn().mockResolvedValue(true),
    companyOf: vi.fn().mockResolvedValue(null),
  });
  const manage = (clients: ClientAdminRepository, credentials = issuer()) => new ManageClients(clients, credentials, recordingAudit());

  it("al cambiar el correo, el usuario de la única persona lo sigue", async () => {
    const clients = repository([login("viejo@example.test")]);
    await manage(clients).update("c1", { email: "nuevo@example.test" }, {});
    expect(clients.update).toHaveBeenCalledWith("c1", expect.objectContaining({ email: "nuevo@example.test" }), "viejo@example.test");
  });

  it("si esa persona también entra a otro cliente, su usuario no cambia", async () => {
    const clients = repository([login("viejo@example.test", true)]);
    await manage(clients).update("c1", { email: "nuevo@example.test" }, {});
    expect(clients.update).toHaveBeenCalledWith("c1", expect.anything(), null);
  });

  it("en una sucursal de empresa el correo no toca el acceso, que es de la empresa", async () => {
    const clients = repository([login("empresa@example.test")], view({ id: "g1", name: "Bogati", branches: 2 }));
    await manage(clients).update("c1", { email: "nuevo@example.test" }, {});
    expect(clients.loginsOf).not.toHaveBeenCalled();
    expect(clients.update).toHaveBeenCalledWith("c1", expect.anything(), null);
  });

  it("si no cambia el correo, ni se busca el acceso", async () => {
    const clients = repository([login("viejo@example.test")]);
    await manage(clients).update("c1", { name: "Cliente nuevo" }, {});
    expect(clients.loginsOf).not.toHaveBeenCalled();
    expect(clients.update).toHaveBeenCalledWith("c1", expect.anything(), null);
  });

  it("con dos personas, cambiar el correo se detiene sin tocar nada", async () => {
    const clients = repository([login("a@example.test"), login("b@example.test")]);
    await expect(manage(clients).update("c1", { email: "nuevo@example.test" }, {})).rejects.toMatchObject({ code: "CLIENT_ACCESS_AMBIGUOUS", status: 409 });
    expect(clients.update).not.toHaveBeenCalled();
  });

  it("con dos personas, restablecer la clave se detiene sin emitir otra", async () => {
    const clients = repository([login("a@example.test"), login("b@example.test")]);
    const credentials = issuer();
    await expect(manage(clients, credentials).resetPassword("c1", {})).rejects.toMatchObject({ code: "CLIENT_ACCESS_AMBIGUOUS", status: 409 });
    expect(credentials.issue).not.toHaveBeenCalled();
    expect(clients.resetPassword).not.toHaveBeenCalled();
  });
});

describe("el caso de uso decide a quién cambiarle el acceso de una empresa", () => {
  const company = { id: "g1", name: "Bogati", legalName: "Bogati S.A.", accessUsername: "a@example.test", manageable: true, createdAt: "", branches: [] } as CompanyView;
  const repository = (logins: string[]): CompanyRepository => ({
    create: vi.fn(), convert: vi.fn(), addBranch: vi.fn(),
    findById: vi.fn().mockResolvedValue(company),
    loginsOf: vi.fn().mockResolvedValue(logins),
    update: vi.fn().mockResolvedValue(true),
    resetPassword: vi.fn().mockResolvedValue(true),
  });
  const manage = (companies: CompanyRepository, credentials = issuer()) => new ManageCompanies(companies, {} as ClientAdminRepository, credentials, recordingAudit());

  it("cambiar el correo de acceso renombra a la única persona", async () => {
    const companies = repository(["a@example.test"]);
    await manage(companies).update("g1", { accessEmail: "nuevo@example.test" }, {});
    expect(companies.update).toHaveBeenCalledWith("g1", { access: { from: "a@example.test", to: "nuevo@example.test" } });
  });

  it("cambiar solo el nombre no busca el acceso", async () => {
    const companies = repository(["a@example.test"]);
    await manage(companies).update("g1", { name: "Bogati Ecuador" }, {});
    expect(companies.loginsOf).not.toHaveBeenCalled();
    expect(companies.update).toHaveBeenCalledWith("g1", { name: "Bogati Ecuador" });
  });

  it("sin nadie con acceso, cambiar el correo o la clave responde 409", async () => {
    const companies = repository([]);
    await expect(manage(companies).update("g1", { accessEmail: "nuevo@example.test" }, {})).rejects.toMatchObject({ code: "COMPANY_LOGIN_NOT_FOUND", status: 409 });
    await expect(manage(companies).resetPassword("g1", {})).rejects.toMatchObject({ code: "COMPANY_LOGIN_NOT_FOUND", status: 409 });
    expect(companies.update).not.toHaveBeenCalled();
    expect(companies.resetPassword).not.toHaveBeenCalled();
  });

  it("con dos personas no se adivina a cuál cambiarle el correo ni la clave", async () => {
    const companies = repository(["a@example.test", "b@example.test"]);
    const credentials = issuer();
    await expect(manage(companies, credentials).update("g1", { accessEmail: "nuevo@example.test" }, {})).rejects.toMatchObject({ code: "COMPANY_ACCESS_AMBIGUOUS", status: 409 });
    await expect(manage(companies, credentials).resetPassword("g1", {})).rejects.toMatchObject({ code: "COMPANY_ACCESS_AMBIGUOUS", status: 409 });
    expect(companies.update).not.toHaveBeenCalled();
    expect(credentials.issue).not.toHaveBeenCalled();
  });

  it("la clave se restablece a la única persona con acceso", async () => {
    const companies = repository(["a@example.test"]);
    const result = await manage(companies).resetPassword("g1", {});
    expect(companies.resetPassword).toHaveBeenCalledWith("g1", "a@example.test", "scrypt$nuevo$h");
    expect(result.credentials).toEqual({ username: "a@example.test", temporaryPassword: "Abcd2345Wxyz" });
  });
});
