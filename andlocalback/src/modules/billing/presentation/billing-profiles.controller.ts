import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, UseFilters } from "@nestjs/common";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { ClientAccessPolicy } from "../../auth/client-access.policy";
import { ApplicationErrorFilter } from "../../recharges/presentation/application-error.filter";
import { GetBillingBook } from "../application/use-cases/get-billing-book";
import { ArchiveBillingProfile, SetDefaultBillingProfile } from "../application/use-cases/manage-billing-default";
import { AddBillingProfile, UpdateBillingProfile } from "../application/use-cases/save-billing-profile";
import { AddBillingProfileDto, BillingProfileDto, SetDefaultBillingProfileDto } from "./dto/billing-profile.dto";

@Controller("me/billing-profiles")
@Roles("CLIENT")
@UseFilters(ApplicationErrorFilter)
export class BillingProfilesController {
  constructor(
    private readonly getBook: GetBillingBook,
    private readonly addProfile: AddBillingProfile,
    private readonly updateProfile: UpdateBillingProfile,
    private readonly archiveProfile: ArchiveBillingProfile,
    private readonly setDefaultProfile: SetDefaultBillingProfile,
    private readonly access: ClientAccessPolicy,
  ) {}

  @Get()
  async book(@CurrentUser() user: AuthPrincipal, @Query("clientId") clientId?: string) {
    const accesses = await this.access.accessesOf(user);
    return this.getBook.execute({ clientId: await this.clientOf(user, clientId), visibleClientIds: accesses.map((access) => access.clientId) });
  }

  @Post()
  async add(@CurrentUser() user: AuthPrincipal, @Body() body: AddBillingProfileDto, @Query("clientId") clientId?: string) {
    const { makeDefault, ...profile } = body;
    return this.addProfile.execute({ clientId: await this.clientOf(user, clientId), profile, makeDefault });
  }

  @Patch(":profileId")
  async update(@CurrentUser() user: AuthPrincipal, @Param("profileId") profileId: string, @Body() body: BillingProfileDto, @Query("clientId") clientId?: string) {
    return this.updateProfile.execute({ clientId: await this.clientOf(user, clientId), profileId, profile: body });
  }

  @Delete(":profileId")
  @HttpCode(204)
  async archive(@CurrentUser() user: AuthPrincipal, @Param("profileId") profileId: string, @Query("clientId") clientId?: string) {
    await this.archiveProfile.execute({ clientId: await this.clientOf(user, clientId), profileId });
  }

  @Put("default")
  @HttpCode(204)
  async setDefault(@CurrentUser() user: AuthPrincipal, @Body() body: SetDefaultBillingProfileDto, @Query("clientId") clientId?: string) {
    await this.setDefaultProfile.execute({ clientId: await this.clientOf(user, clientId), profileId: body.profileId });
  }

  private async clientOf(user: AuthPrincipal, requested: string | undefined): Promise<string> {
    return (await this.access.branch(user, requested)).clientId;
  }
}
