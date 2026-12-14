import styles from "./billing-details.module.css";

export type BillingDetailRow = { label: string; value: string | readonly string[] | null };

export default function BillingDetails({ id, rows }: { id: string; rows: readonly BillingDetailRow[] }) {
  return <dl id={id} className={styles.details}>
    {rows.map((row) => <div key={row.label} className={styles.row}>
      <dt>{row.label}</dt>
      <dd data-empty={row.value === null || undefined}>{typeof row.value === "string" || row.value === null ? row.value ?? "sin registrar" : row.value.map((line) => <span key={line} className={styles.line}>{line}</span>)}</dd>
    </div>)}
  </dl>;
}
