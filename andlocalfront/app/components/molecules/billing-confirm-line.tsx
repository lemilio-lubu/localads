import { ReceiptText } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./billing-confirm-line.module.css";

export type BilledTo = { name: string; ruc: string | null; email: string; own: boolean };

export default function BillingConfirmLine({ billedTo, credit }: { billedTo: BilledTo; credit: boolean }) {
  return (
    <p className={styles.line}>
      <ReceiptText size={20} strokeWidth={1.75} aria-hidden="true" />
      <span>
        Factura a <b>{billedTo.name}</b>
        {billedTo.ruc && <span className={styles.id}>RUC {billedTo.ruc}</span>}
        {credit && !billedTo.own && <small>A crédito, a su nombre. El pago es tuyo.</small>}
      </span>
    </p>
  );
}

export function billingDeliveryNote(billedTo: BilledTo): ReactNode {
  return <>La factura a nombre de <b>{billedTo.name}</b> llegará a <b>{billedTo.email}</b> en máximo 3 horas. También la encuentras en tus transacciones.</>;
}
