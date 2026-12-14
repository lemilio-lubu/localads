import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { describe, expect, it, vi } from "vitest";
import { ADMIN_SCOPE } from "../../../common/access/manager-scope";
import { ROLES_KEY } from "../../auth/auth.decorators";
import type { AuthPrincipal } from "../../auth/auth.types";
import { AccountType, AdvertisingPlatform } from "../../recharges/domain/recharge.types";
import type { ManageCompanies } from "../application/use-cases/manage-companies";
import { CompaniesController } from "./companies.controller";
import { ConvertToCompanyDto, CreateCompanyDto, UpdateCompanyDto } from "./dto/company.dto";

/* El controlador de empresas solo traduce: el alcance sale del token, nunca
   del cuerpo, y la razón social llega al caso de uso. Las reglas de empresas
   están probadas en test/multicuenta-fase-2.spec.ts. */
const admin: AuthPrincipal = { userId: "admin-1", username: "admin", role: "ADMIN", clientId: null, accountId: null, accountType: null };
const manager: AuthPrincipal = { ...admin, userId: "gestor-1", role: "GESTOR" };

function controller() {
  const companies = {
    create: vi.fn().mockResolvedValue({ id: "g1" }),
    convert: vi.fn().mockResolvedValue({ id: "g1" }),
    get: vi.fn().mockResolvedValue({ id: "g1" }),
    update: vi.fn().mockResolvedValue({ id: "g1" }),
    addBranch: vi.fn().mockResolvedValue({ id: "c2" }),
    resetPassword: vi.fn().mockResolvedValue({ temporaryPassword: "x" }),
  };
  return { companies, controller: new CompaniesController(companies as unknown as ManageCompanies) };
}

const branch = { name: "Migo Norte", email: "norte@migo.test", ruc: "1790012345001", accountType: AccountType.POSTPAID, platforms: [AdvertisingPlatform.META] };

describe("empresas: controlador", () => {
  it("solo el equipo (admin y gestor) llega a las empresas", () => {
    expect(Reflect.getMetadata(ROLES_KEY, CompaniesController)).toEqual(["ADMIN", "GESTOR"]);
  });

  it("el gestor actúa con su alcance y el admin sin recorte", async () => {
    const { companies, controller: subject } = controller();
    const body = plainToInstance(CreateCompanyDto, { name: "Migo", legalName: "Comercial Migo S.A.", accessEmail: "migo@migo.test", branches: [branch], managerId: "gestor-2" });
    await subject.create(body, manager);
    expect(companies.create).toHaveBeenCalledWith(body, { managerId: "gestor-1" }, "gestor-2");
    await subject.get("g1", admin);
    expect(companies.get).toHaveBeenCalledWith("g1", ADMIN_SCOPE);
  });

  it("al convertir un cliente, la razón social y el nombre de sucursal llegan al caso de uso", async () => {
    const { companies, controller: subject } = controller();
    await subject.fromClient(plainToInstance(ConvertToCompanyDto, { clientId: "c1", name: "Migo", legalName: "Comercial Migo S.A.", branchName: "Migo Norte" }), admin);
    expect(companies.convert).toHaveBeenCalledWith("c1", { name: "Migo", legalName: "Comercial Migo S.A.", branchName: "Migo Norte" }, ADMIN_SCOPE);
  });

  it("el gestor de una sucursal nueva se separa del perfil", async () => {
    const { companies, controller: subject } = controller();
    await subject.addBranch("g1", { ...branch, creditDays: 0, creditLimit: 0, managerId: "gestor-2" }, admin);
    expect(companies.addBranch).toHaveBeenCalledWith("g1", { ...branch, creditDays: 0, creditLimit: 0 }, ADMIN_SCOPE, "gestor-2");
  });
});

describe("empresas: datos de entrada", () => {
  async function failing(dto: object) {
    return (await validate(dto)).map((error) => error.property);
  }

  it("crear o convertir exige razón social de 2 a 300 caracteres", async () => {
    const base = { name: "Migo", accessEmail: "migo@migo.test", branches: [branch] };
    expect(await failing(plainToInstance(CreateCompanyDto, base))).toContain("legalName");
    expect(await failing(plainToInstance(CreateCompanyDto, { ...base, legalName: "M" }))).toContain("legalName");
    expect(await failing(plainToInstance(CreateCompanyDto, { ...base, legalName: "x".repeat(301) }))).toContain("legalName");
    expect(await failing(plainToInstance(CreateCompanyDto, { ...base, legalName: "Comercial Migo S.A." }))).toEqual([]);
    expect(await failing(plainToInstance(ConvertToCompanyDto, { clientId: "c1", name: "Migo" }))).toContain("legalName");
  });

  it("al editar, la razón social es opcional pero si viene se valida", async () => {
    expect(await failing(plainToInstance(UpdateCompanyDto, { name: "Migo" }))).toEqual([]);
    expect(await failing(plainToInstance(UpdateCompanyDto, { legalName: "M" }))).toEqual(["legalName"]);
  });
});
