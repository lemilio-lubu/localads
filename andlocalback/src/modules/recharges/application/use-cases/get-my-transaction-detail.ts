import { ApplicationError } from "../../../../common/errors/application.error";
import { ClientTransactionDetailView, Phase7QueryPort } from "../ports/phase7-query.ports";
import { requiredClientIds, requiredQueryId } from "./phase7-query.validation";

export class GetMyTransactionDetail {
  constructor(private readonly queries: Phase7QueryPort) {}

  async execute(input: Readonly<{ clientIds: readonly string[]; transactionId: string }>): Promise<ClientTransactionDetailView> {
    const clientIds = requiredClientIds(input.clientIds);
    const transactionId = requiredQueryId(input.transactionId, "TRANSACTION_REQUIRED", "La transaccion es obligatoria");
    const detail = await this.queries.findTransactionDetailByClient({ clientIds, transactionId });
    if (!detail) throw new ApplicationError("TRANSACTION_NOT_FOUND", "La transaccion no existe", 404);
    return detail;
  }
}
