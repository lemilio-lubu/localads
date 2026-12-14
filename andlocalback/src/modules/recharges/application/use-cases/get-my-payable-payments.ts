import { PayablePaymentView, Phase7QueryPort } from "../ports/phase7-query.ports";
import { requiredClientIds } from "./phase7-query.validation";

export class GetMyPayablePayments {
  constructor(private readonly queries: Phase7QueryPort) {}

  async execute(input: Readonly<{ clientIds: readonly string[] }>): Promise<readonly PayablePaymentView[]> {
    return this.queries.listPayablePaymentsByClients(requiredClientIds(input.clientIds));
  }
}
