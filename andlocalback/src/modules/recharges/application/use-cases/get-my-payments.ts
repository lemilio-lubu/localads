import { AdvertisingPlatform } from "../../domain/recharge.types";
import { ClientPaymentGroupView, PageResult, Phase7QueryPort } from "../ports/phase7-query.ports";
import { assertDateRange, optionalDate, optionalText, pagination, requiredClientIds } from "./phase7-query.validation";

export type GetMyPaymentsQuery = Readonly<{
  /* Las sucursales que abarca: una, o todas las de la persona. */
  clientIds: readonly string[];
  page?: number;
  pageSize?: number;
  search?: string;
  platform?: AdvertisingPlatform;
  dateFrom?: Date | string;
  dateTo?: Date | string;
}>;

/* La lista del cliente por pagos: el pago es la transacción, así que una
   transferencia que cubre varias recargas es una sola fila. */
export class GetMyPayments {
  constructor(private readonly queries: Phase7QueryPort) {}

  execute(input: GetMyPaymentsQuery): Promise<PageResult<ClientPaymentGroupView>> {
    const clientIds = requiredClientIds(input.clientIds);
    const dateFrom = optionalDate(input.dateFrom, "dateFrom");
    const dateTo = optionalDate(input.dateTo, "dateTo");
    assertDateRange(dateFrom, dateTo);
    return this.queries.listPaymentsByClient({
      clientIds,
      ...pagination(input.page, input.pageSize),
      search: optionalText(input.search),
      platform: input.platform,
      dateFrom,
      dateTo,
    });
  }
}
