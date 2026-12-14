import styles from "./billing-tag.module.css";

const labels = { own: "tus datos", other: "otros datos", default: "siempre" } as const;

export default function BillingTag({ kind }: { kind: keyof typeof labels }) {
  return <span className={styles.tag} data-kind={kind}>{labels[kind]}</span>;
}
