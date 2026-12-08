import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseFilters,
} from "@nestjs/common";
import { TransactionsGateway } from "./transactions.gateway";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { requireOwnAccount } from "../../auth/own-account";
import { ClientAccessPolicy } from "../../auth/client-access.policy";
import { ApproveCampaignActivation } from "../application/use-cases/approve-campaign-activation";
import { ListClientCampaignActivations } from "../application/use-cases/list-client-campaign-activations";
import { ListPendingCampaignActivations } from "../application/use-cases/list-pending-campaign-activations";
import { RejectCampaignActivation } from "../application/use-cases/reject-campaign-activation";
import { RequestCampaignActivation } from "../application/use-cases/request-campaign-activation";
import { StartCampaignActivationReview } from "../application/use-cases/start-campaign-activation-review";
import { ApplicationErrorFilter } from "./application-error.filter";
import { scopeFor, withUnassigned } from "../../../common/access/manager-scope";
import { AssertManagerScope } from "../application/ports/manager-scope.ports";
import {
  CampaignActivationRejectionDto,
  CampaignActivationReviewDecisionDto,
  CreateCampaignActivationRequestDto,
  ListAdminCampaignActivationRequestsQueryDto,
  ListOwnCampaignActivationRequestsQueryDto,
} from "./dto/campaign-activation-request.dto";

@Controller("campaign-activation-requests")
@UseFilters(ApplicationErrorFilter)
export class CampaignActivationRequestsController {
  constructor(
    private readonly requestActivation: RequestCampaignActivation,
    private readonly listClientActivations: ListClientCampaignActivations,
    private readonly realtime: TransactionsGateway,
    private readonly access?: ClientAccessPolicy,
  ) {}

  @Post()
  @Roles("CLIENT")
  async request(@Body() body: CreateCampaignActivationRequestDto, @CurrentUser() user?: AuthPrincipal) {
    const result = await this.requestActivation.execute({
      accountId: await requireOwnAccount(this.access, user, body.accountId),
      platform: body.platform,
      requesterName: body.requesterName,
      externalAccountId: body.externalAccountId,
      phone: body.phone,
      firstRechargeAmount: Number(body.firstRechargeAmount),
    });
    this.realtime?.publishPlatforms(result.clientId);
    return result;
  }

  @Get()
  @Roles("CLIENT")
  async listOwn(@Query() query: ListOwnCampaignActivationRequestsQueryDto, @CurrentUser() user?: AuthPrincipal) {
    return this.listClientActivations.execute({ accountId: await requireOwnAccount(this.access, user, query.accountId) });
  }
}

/* Admin y gestor comparten pantalla y decisiones; lo que separa a uno de otro
   es la cartera, comprobada antes de cada decision. */
@Controller("admin/campaign-activation-requests")
@UseFilters(ApplicationErrorFilter)
@Roles("ADMIN", "GESTOR")
export class AdminCampaignActivationRequestsController {
  constructor(
    private readonly listPendingActivations: ListPendingCampaignActivations,
    private readonly startReview: StartCampaignActivationReview,
    private readonly approveActivation: ApproveCampaignActivation,
    private readonly rejectActivation: RejectCampaignActivation,
    private readonly realtime: TransactionsGateway,
    private readonly scope: AssertManagerScope,
  ) {}

  @Get()
  list(@Query() query: ListAdminCampaignActivationRequestsQueryDto, @CurrentUser() user: AuthPrincipal) {
    const { managerId, unassigned } = withUnassigned(scopeFor(user), query.owner === "unassigned");
    return this.listPendingActivations.execute({ status: query.status, managerId, unassigned });
  }

  @Patch(":id/review")
  async review(@Param("id") requestId: string, @Body() body: CampaignActivationReviewDecisionDto, @CurrentUser() user?: AuthPrincipal) {
    if (user) await this.scope.activationRequest(requestId, scopeFor(user));
    const result = await this.startReview.execute({ requestId, administratorId: user?.userId ?? body.administratorId });
    this.realtime?.publishPlatforms(result.clientId);
    return result;
  }

  @Patch(":id/approve")
  async approve(@Param("id") requestId: string, @Body() body: CampaignActivationReviewDecisionDto, @CurrentUser() user?: AuthPrincipal) {
    if (user) await this.scope.activationRequest(requestId, scopeFor(user));
    const result = await this.approveActivation.execute({ requestId, administratorId: user?.userId ?? body.administratorId });
    this.realtime?.publishPlatforms(result.clientId);
    return result;
  }

  @Patch(":id/reject")
  async reject(@Param("id") requestId: string, @Body() body: CampaignActivationRejectionDto, @CurrentUser() user?: AuthPrincipal) {
    if (user) await this.scope.activationRequest(requestId, scopeFor(user));
    const result = await this.rejectActivation.execute({
      requestId,
      administratorId: user?.userId ?? body.administratorId,
      reason: body.reason,
    });
    this.realtime?.publishPlatforms(result.clientId);
    return result;
  }
}

