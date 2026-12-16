import { Pauta } from "../../domain/entities/pauta";
import { Payment } from "../../domain/entities/payment";
import { Transaction } from "../../domain/entities/transaction";
import { MonetaryAmount } from "../../domain/value-objects/monetary-amount";
import {
  AccountStatus,
  AccountType,
  ClientStatus,
} from "../../domain/recharge.types";
import { PrepaidTransactionView } from "./multi-recharge.ports";

export type PostpaidRechargeContext = Readonly<{
  client: Readonly<{ id: string; status: ClientStatus }> | null;
  account: Readonly<{
    id: string;
    clientId: string;
    status: AccountStatus;
    type: AccountType;
    creditDays: number;
    creditLimit: MonetaryAmount;
    creditUsed: MonetaryAmount;
    /* Deudas propias con la fecha límite pasada y sin pagar, estén en crédito,
       vencidas o en revisión: mientras haya alguna no se concede más crédito.
       Contar la revisión evita que subir un comprobante esquive el bloqueo. */
    overduePayments: number;
  }> | null;
  pautas: readonly Pauta[];
}>;

export type PostpaidTransactionView = Omit<PrepaidTransactionView, "receipt">;

export type PostpaidTransactionRecord = Readonly<{
  transaction: Transaction;
  payment: Payment;
  billingProfileId: string | null;
}>;

/**
 * Persistence boundary for postpaid recharge requests. savePostpaid must
 * atomically reserve the transaction total as credit and persist the single
 * transaction, all its details and its payment obligation.
 */
export interface PostpaidTransactionPersistencePort {
  /* asOf: la hora con la que se decide qué deudas ya pasaron su fecha límite. */
  loadPostpaidContext(accountId: string, asOf: Date): Promise<PostpaidRechargeContext>;
  findPostpaidByIdempotencyKey(clientId: string, idempotencyKey: string): Promise<PostpaidTransactionView | null>;
  savePostpaid(record: PostpaidTransactionRecord): Promise<PostpaidTransactionView>;
  /* clientIds: los clientes de los pagos marcados, para avisar a sus pantallas. */
  markOverduePayments(asOf: Date): Promise<Readonly<{ count: number; clientIds: readonly string[] }>>;
  /* Marca los recordatorios de vencimiento que tocan ahora y escribe su hecho
     en la misma transacción: cada uno sale una sola vez. Devuelve cuántos. */
  remindDuePayments(now: Date): Promise<number>;
}

export const POSTPAID_TRANSACTION_PERSISTENCE = Symbol("POSTPAID_TRANSACTION_PERSISTENCE");
