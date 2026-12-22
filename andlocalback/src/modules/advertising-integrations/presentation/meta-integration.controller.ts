import { Body, Controller, Get, HttpCode, Post, UseFilters } from "@nestjs/common";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { ApplicationErrorFilter } from "../../recharges/presentation/application-error.filter";
import { BindMetaAccounts } from "../application/use-cases/bind-meta-accounts";
import { DiscoverMetaAccounts } from "../application/use-cases/discover-meta-accounts";
import { GetMetaIntegrationStatus } from "../application/use-cases/get-meta-integration-status";
import { ImportMetaAccounts } from "../application/use-cases/import-meta-accounts";
import { ListMetaAccounts } from "../application/use-cases/list-meta-accounts";
import { BindMetaAccountsDto, ImportMetaAccountsDto } from "./dto/meta-integration.dto";

/* Integración Meta Ads: todo es de ADMIN. El catálogo central nunca llega al
   portal del cliente (ARD-002 §14). */
@Controller("integrations/meta")
@UseFilters(ApplicationErrorFilter)
export class MetaIntegrationController {
  constructor(
    private readonly getStatus: GetMetaIntegrationStatus,
    private readonly discoverAccounts: DiscoverMetaAccounts,
    private readonly importAccounts: ImportMetaAccounts,
    private readonly listAccounts: ListMetaAccounts,
    private readonly bindAccounts: BindMetaAccounts,
  ) {}

  @Get("status")
  @Roles("ADMIN")
  status() {
    return this.getStatus.execute();
  }

  @Post("discover")
  @Roles("ADMIN")
  @HttpCode(200)
  discover() {
    return this.discoverAccounts.execute();
  }

  @Post("accounts/import")
  @Roles("ADMIN")
  @HttpCode(200)
  import(@Body() body: ImportMetaAccountsDto) {
    return this.importAccounts.execute({ ids: body.ids });
  }

  @Get("accounts")
  @Roles("ADMIN")
  accounts() {
    return this.listAccounts.execute();
  }

  @Post("bindings/bulk")
  @Roles("ADMIN")
  @HttpCode(200)
  bind(@Body() body: BindMetaAccountsDto, @CurrentUser() user: AuthPrincipal) {
    return this.bindAccounts.execute({ actorId: user.userId, bindings: body.bindings });
  }
}
