/* Los dos códigos del dominio, en un solo sitio.

   - El del **pago** («TX-<uuid>») es el que el cliente ve y le pasa al admin o
     al gestor para que busque su transferencia. Una transferencia puede cubrir
     varias recargas, incluso de varias sucursales: el código es uno por pago.
     Mismo formato que tenían las recargas antes del cambio, así que los
     códigos viejos y los nuevos se ven igual.
   - El de la **recarga** («REC-<id>») queda por dentro: lo usan el admin, la
     factura y Migo. Las recargas anteriores al cambio conservan su «TX-<uuid>»
     porque ya figura en facturas autorizadas. */

export const PAYMENT_CODE_PREFIX = "TX-";
export const RECHARGE_CODE_PREFIX = "REC-";

export function paymentCode(uuid: string): string {
  return `${PAYMENT_CODE_PREFIX}${uuid}`;
}

export function rechargeCode(transactionId: string): string {
  return `${RECHARGE_CODE_PREFIX}${transactionId}`;
}
