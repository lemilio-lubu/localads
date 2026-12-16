import { ReceiptText } from "lucide-react";
import TextButton from "../atoms/text-button";
import BillingChoiceText, { type BillingChoiceView } from "./billing-choice-text";
import styles from "./billing-recipient-summary.module.css";

export default function BillingRecipientSummary({ choice, onChange, disabled = false }: { choice: BillingChoiceView; onChange: () => void; disabled?: boolean }) {
  return (
    <div className={styles.summary}>
      <span className={styles.icon} aria-hidden="true"><ReceiptText size={20} strokeWidth={1.75} /></span>
      <div className={styles.body}>
        <small>Factura a</small>
        <BillingChoiceText choice={choice} inline />
      </div>
      <TextButton size="body-sm" aria-haspopup="dialog" aria-label="cambiar a quién se factura" disabled={disabled} onClick={onChange}>cambiar</TextButton>
    </div>
  );
}
