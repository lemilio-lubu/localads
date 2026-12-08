import { TransactionPaymentStatus, TransactionRechargeStatus } from "../../domain/model/domain-status";
import { PageResult, Phase7QueryPort, TransactionListItemView } from "../ports/phase7-query.ports";
import { assertDateRange, optionalDate, optionalText, pagination, requiredClientIds } from "./phase7-query.validation";

export type GetMyTransactionsQuery = Readonly<{
  /* Las sucursales que abarca: una, o todas las de la persona. */
  clientIds: readonly string[];
  page?: number;
  pageSize?: number;
  search?: string;
  rechargeStatus?: TransactionRechargeStatus;
  paymentStatus?: TransactionPaymentStatus;
  dateFrom?: Date | string;
  dateTo?: Date | string;
}>;

export class GetMyTransactions {
  constructor(private readonly queries: Phase7QueryPort) {}

  execute(input: GetMyTransactionsQuery): Promise<PageResult<TransactionListItemView>> {
    const clientIds = requiredClientIds(input.clientIds);
    const dateFrom = optionalDate(input.dateFrom, "dateFrom");
    const dateTo = optionalDate(input.dateTo, "dateTo");
    assertDateRange(dateFrom, dateTo);
    return this.queries.listTransactionsByClient({
      clientIds,
      ...pagination(input.page, input.pageSize),
      search: optionalText(input.search),
      rechargeStatus: input.rechargeStatus,
      paymentStatus: input.paymentStatus,
      dateFrom,
      dateTo,
    });
  }
}
