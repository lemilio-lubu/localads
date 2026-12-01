import { PayablePaymentView, Phase7QueryPort } from "../ports/phase7-query.ports";
import { requiredQueryId } from "./phase7-query.validation";

/* Lo que el cliente pospago debe y puede pagar ahora: es la lista de la que
   elige qué recargas cubre una transferencia. */
export class GetMyPayablePayments {
  constructor(private readonly queries: Phase7QueryPort) {}

  async execute(input: Readonly<{ clientId: string }>): Promise<readonly PayablePaymentView[]> {
    const clientId = requiredQueryId(input.clientId, "CLIENT_REQUIRED", "El cliente es obligatorio");
    return this.queries.listPayablePaymentsByClient(clientId);
  }
}
