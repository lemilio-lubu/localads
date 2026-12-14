import { Controller, Get, Param, Query, UseFilters } from "@nestjs/common";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { ApplicationError } from "../../../common/errors/application.error";
import { scopeFor, withUnassigned } from "../../../common/access/manager-scope";
import { GetAdminTransactionDetail } from "../application/use-cases/get-admin-transaction-detail";
import { GetMyPautas } from "../application/use-cases/get-my-pautas";
import { GetRechargeContext } from "../application/use-cases/get-recharge-context";
import { GetMyTransactionDetail } from "../application/use-cases/get-my-transaction-detail";
import { GetMyTransactions } from "../application/use-cases/get-my-transactions";
import { GetMyPayments } from "../application/use-cases/get-my-payments";
import { GetWalletOverview } from "../application/use-cases/get-wallet-overview";
import { GetMyPayablePayments } from "../application/use-cases/get-my-payable-payments";
import { ListAdminTransactions } from "../application/use-cases/list-admin-transactions";
import { ListVerifications } from "../application/use-cases/list-verifications";
import { ApplicationErrorFilter } from "./application-error.filter";
import { requireClientId } from "./client-identity";
import { ClientAccessPolicy } from "../../auth/client-access.policy";
import {
  AdminTransactionsQueryDto,
  AdminVerificationsQueryDto,
  MyPaymentsQueryDto,
  MyTransactionsQueryDto,
} from "./dto/phase7-query.dto";

@Controller("me")
@UseFilters(ApplicationErrorFilter)
@Roles("CLIENT")
export class MyRechargeQueriesController {
  constructor(
    private readonly getPautas: GetMyPautas,
    private readonly getContext: GetRechargeContext,
    private readonly getWallet: GetWalletOverview,
    private readonly getTransactions: GetMyTransactions,
    private readonly getTransactionDetail: GetMyTransactionDetail,
    private readonly getPayablePayments: GetMyPayablePayments,
    private readonly getPayments: GetMyPayments,
    private readonly access: ClientAccessPolicy,
  ) {}

  /* Las sucursales de la persona, para el selector del portal. Con una
     sola, el portal no enseña selector. */
  @Get("branches")
  async branches(@CurrentUser() user: AuthPrincipal) {
    const accesses = await this.access.accessesOf(user);
    return accesses.map(({ clientId, accountId, accountType, name, company }) => ({ clientId, accountId, accountType, name, company }));
  }

  /* Sin ?clientId=, lo que debe en todas sus sucursales. */
  @Get("payable-payments")
  async payablePayments(@CurrentUser() user: AuthPrincipal | string | undefined, @Query("clientId") clientId?: string) {
    return this.getPayablePayments.execute({ clientIds: await this.scopeOf(user, clientId) });
  }

  @Get("recharge-context")
  async rechargeContext(@CurrentUser() user: AuthPrincipal | string | undefined, @Query("clientId") clientId?: string) {
    return this.getContext.execute({ clientId: await this.branchOf(user, clientId) });
  }

  @Get("pautas")
  async pautas(@CurrentUser() user: AuthPrincipal | string | undefined, @Query("clientId") clientId?: string) {
    return this.getPautas.execute({ clientId: await this.branchOf(user, clientId) });
  }

  @Get("wallet")
  async wallet(@CurrentUser() user: AuthPrincipal | string | undefined, @Query("clientId") clientId?: string) {
    return this.getWallet.execute({ clientId: await this.branchOf(user, clientId) });
  }

  /* Sin ?clientId=, las recargas de todas sus sucursales. */
  @Get("transactions")
  async transactions(
    @CurrentUser() user: AuthPrincipal | string | undefined,
    @Query() query: MyTransactionsQueryDto,
  ) {
    return this.getTransactions.execute({
      clientIds: await this.scopeOf(user, query.clientId),
      page: query.page,
      pageSize: query.limit,
      search: query.search,
      rechargeStatus: query.rechargeStatus,
      paymentStatus: query.paymentStatus,
      dateFrom: toDate(query.from),
      dateTo: toDate(query.to),
    });
  }

  /* La lista del cliente: lo que debe y sus pagos, una fila por transferencia.
     Sin ?clientId=, de todas sus sucursales. */
  @Get("payments")
  async payments(
    @CurrentUser() user: AuthPrincipal | string | undefined,
    @Query() query: MyPaymentsQueryDto,
  ) {
    return this.getPayments.execute({
      clientIds: await this.scopeOf(user, query.clientId),
      page: query.page,
      pageSize: query.limit,
      search: query.search,
      platform: query.platform,
      dateFrom: toDate(query.from),
      dateTo: toDate(query.to),
    });
  }

  @Get("transactions/:transactionId")
  async transactionDetail(
    @CurrentUser() user: AuthPrincipal | string | undefined,
    @Param("transactionId") transactionId: string,
  ) {
    return this.getTransactionDetail.execute({
      clientIds: await this.scopeOf(user),
      transactionId: requirePathId(transactionId, "TRANSACTION_ID_REQUIRED"),
    });
  }

  private async branchOf(user: AuthPrincipal | string | undefined, requested?: string) {
    if (typeof user === "string" || user === undefined) return requireClientId(user);
    return (await this.access.branch(user, requested)).clientId;
  }

  private async scopeOf(user: AuthPrincipal | string | undefined, requested?: string) {
    if (typeof user === "string" || user === undefined) return [requireClientId(user)];
    return this.access.clientIds(user, requested);
  }
}

/* Admin y gestor comparten estas tres pantallas; lo unico que cambia es el
   alcance, que sale del token en cada metodo. */
@Controller("admin")
@UseFilters(ApplicationErrorFilter)
@Roles("ADMIN", "GESTOR")
export class AdminRechargeQueriesController {
  constructor(
    private readonly listTransactions: ListAdminTransactions,
    private readonly getTransactionDetail: GetAdminTransactionDetail,
    private readonly listVerifications: ListVerifications,
  ) {}

  @Get("transactions")
  transactions(@Query() query: AdminTransactionsQueryDto, @CurrentUser() user: AuthPrincipal) {
    return this.listTransactions.execute({
      ...scopeOf(user, query.owner),
      page: query.page,
      pageSize: query.limit,
      search: query.search,
      clientId: query.clientId,
      accountType: query.accountType,
      rechargeStatus: query.rechargeStatus,
      paymentStatus: query.paymentStatus,
      dateFrom: toDate(query.from),
      dateTo: toDate(query.to),
    });
  }

  @Get("transactions/:transactionId")
  transactionDetail(@Param("transactionId") transactionId: string, @CurrentUser() user: AuthPrincipal) {
    return this.getTransactionDetail.execute({
      transactionId: requirePathId(transactionId, "TRANSACTION_ID_REQUIRED"),
      managerId: scopeFor(user).managerId,
    });
  }

  @Get("verifications")
  verifications(@Query() query: AdminVerificationsQueryDto, @CurrentUser() user: AuthPrincipal) {
    return this.listVerifications.execute({
      ...scopeOf(user, query.owner),
      page: query.page,
      pageSize: query.limit,
      scope: query.scope,
      status: query.status,
      search: query.search,
      clientId: query.clientId,
      bank: query.bank,
      dateFrom: toDate(query.from),
      dateTo: toDate(query.to),
    });
  }
}

function toDate(value: string | undefined): Date | undefined {
  return value ? new Date(value) : undefined;
}

function requirePathId(value: string | undefined, code: string): string {
  const id = value?.trim();
  if (!id) throw new ApplicationError(code, "El identificador es obligatorio");
  return id;
}


/* La autoridad sale del token y el filtro de la query; se combinan aqui para
   que las dos pantallas lo hagan igual. */
function scopeOf(user: AuthPrincipal, owner?: "unassigned") {
  const { managerId, unassigned } = withUnassigned(scopeFor(user), owner === "unassigned");
  return { managerId, unassigned };
}
