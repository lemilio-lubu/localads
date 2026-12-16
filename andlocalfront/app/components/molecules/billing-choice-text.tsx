import BillingTag from "../atoms/billing-tag";
import styles from "./billing-choice-text.module.css";

export type BillingChoiceView = { name: string; ruc: string | null; email: string; own: boolean; isDefault?: boolean };

export default function BillingChoiceText({ choice, showDefault = false, showOther = true, showEmail = true, inline = false }: { choice: BillingChoiceView; showDefault?: boolean; showOther?: boolean; showEmail?: boolean; inline?: boolean }) {
  const identification = choice.ruc ? `RUC ${choice.ruc}` : "sin RUC registrado";
  return (
    <span className={styles.text}>
      <span className={styles.name}><strong>{choice.name}</strong>{choice.own ? <BillingTag kind="own" /> : showOther && <BillingTag kind="other" />}{showDefault && choice.isDefault && <BillingTag kind="default" />}</span>
      {inline
        ? <span className={styles.detail}><span className={styles.id}>{identification}</span> · {choice.email}</span>
        : <><span className={`${styles.detail} ${styles.id}`}>{identification}</span>{showEmail && <span className={styles.detail}>{choice.email}</span>}</>}
    </span>
  );
}
