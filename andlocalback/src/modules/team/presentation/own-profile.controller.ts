import { Body, Controller, Patch, Put, UseFilters } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { passwordChangeRateLimit } from "../../auth/rate-limit";
import { ApplicationErrorFilter } from "../../recharges/presentation/application-error.filter";
import { ManageOwnProfile } from "../application/use-cases/manage-own-profile";
import { ChangeOwnEmailDto, RenameOwnProfileDto } from "./dto/own-profile.dto";

/* Siempre el propio: el usuario sale del token. El nombre y el correo de un
   cliente son los de su ficha (y su factura): los cambia el equipo. */
@Controller("me/profile")
@UseFilters(ApplicationErrorFilter)
export class OwnProfileController {
  constructor(private readonly profile: ManageOwnProfile) {}

  @Patch()
  @Roles("ADMIN", "GESTOR")
  rename(@CurrentUser() user: AuthPrincipal, @Body() body: RenameOwnProfileDto) {
    return this.profile.rename(user.userId, body.name);
  }

  @Put("email")
  @Roles("ADMIN")
  @Throttle(passwordChangeRateLimit)
  changeEmail(@CurrentUser() user: AuthPrincipal, @Body() body: ChangeOwnEmailDto) {
    return this.profile.changeEmail(user.userId, body.email, body.password);
  }
}
