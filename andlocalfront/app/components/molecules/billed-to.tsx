import { useId } from "react";
import BillingTag from "../atoms/billing-tag";
import styles from "./billed-to.module.css";

export type BilledToView = { name: string; idNumber: string | null; email: string; branch: string | null; otherData: boolean };

export default function BilledTo({ billedTo, className = "" }: { billedTo: BilledToView; className?: string }) {
  const titleId = useId();
  return <section className={`${styles.billedTo} ${className}`} aria-labelledby={titleId}>
    <strong id={titleId} className={styles.title}>Facturado a</strong>
    <p className={styles.name}><b>{billedTo.name}</b>{billedTo.otherData && <BillingTag kind="other" />}</p>
    <p className={styles.detail}><span className={styles.id}>{billedTo.idNumber ? `RUC ${billedTo.idNumber}` : "sin RUC registrado"}</span> · {billedTo.email}</p>
    {billedTo.branch && <p className={styles.detail}>Sucursal {billedTo.branch}</p>}
  </section>;
}
