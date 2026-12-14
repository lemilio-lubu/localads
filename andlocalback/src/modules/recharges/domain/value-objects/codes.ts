export const PAYMENT_CODE_PREFIX = "TX-";
export const RECHARGE_CODE_PREFIX = "REC-";

export function paymentCode(uuid: string): string {
  return `${PAYMENT_CODE_PREFIX}${uuid}`;
}

export function rechargeCode(transactionId: string): string {
  return `${RECHARGE_CODE_PREFIX}${transactionId}`;
}
