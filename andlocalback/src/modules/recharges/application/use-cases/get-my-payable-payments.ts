import { PayablePaymentView, Phase7QueryPort } from "../ports/phase7-query.ports";
import { requiredClientIds } from "./phase7-query.validation";

/* Lo que el cliente pospago debe y puede pagar ahora: es la lista de la que
   elige qué recargas cubre una transferencia. Con varias sucursales, la de
   todas las que se le piden: una transferencia puede pagarlas juntas. */
export class GetMyPayablePayments {
  constructor(private readonly queries: Phase7QueryPort) {}

  async execute(input: Readonly<{ clientIds: readonly string[] }>): Promise<readonly PayablePaymentView[]> {
    return this.queries.listPayablePaymentsByClients(requiredClientIds(input.clientIds));
  }
}
