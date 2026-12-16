import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, UseFilters } from "@nestjs/common";
import { ApplicationErrorFilter } from "../../recharges/presentation/application-error.filter";
import { ManageCompanies } from "../application/use-cases/manage-companies";
import { AddBranchDto, ConvertToCompanyDto, CreateCompanyDto, UpdateCompanyDto } from "./dto/company.dto";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { scopeFor } from "../../../common/access/manager-scope";

@Controller("admin/companies")
@Roles("ADMIN", "GESTOR")
@UseFilters(ApplicationErrorFilter)
export class CompaniesController {
  constructor(private readonly companies: ManageCompanies) {}

  @Post() create(@Body() body: CreateCompanyDto, @CurrentUser() user: AuthPrincipal) {
    return this.companies.create(body, scopeFor(user), body.managerId);
  }

  @Post("from-client") fromClient(@Body() body: ConvertToCompanyDto, @CurrentUser() user: AuthPrincipal) {
    return this.companies.convert(body.clientId, { name: body.name, legalName: body.legalName, branchName: body.branchName }, scopeFor(user));
  }

  @Get(":id") get(@Param("id") id: string, @CurrentUser() user: AuthPrincipal) { return this.companies.get(id, scopeFor(user)); }
  @Patch(":id") update(@Param("id") id: string, @Body() body: UpdateCompanyDto, @CurrentUser() user: AuthPrincipal) { return this.companies.update(id, body, scopeFor(user)); }

  @Post(":id/branches") addBranch(@Param("id") id: string, @Body() body: AddBranchDto, @CurrentUser() user: AuthPrincipal) {
    const { managerId, ...profile } = body;
    return this.companies.addBranch(id, profile, scopeFor(user), managerId);
  }

  @Post(":id/password-reset")
  @HttpCode(HttpStatus.OK)
  resetPassword(@Param("id") id: string, @CurrentUser() user: AuthPrincipal) { return this.companies.resetPassword(id, scopeFor(user)); }
}
