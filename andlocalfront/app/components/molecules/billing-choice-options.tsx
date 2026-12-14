import BillingChoiceText, { type BillingChoiceView } from "./billing-choice-text";
import styles from "./billing-choice-options.module.css";

export type BillingOption = BillingChoiceView & { id: string };

export default function BillingChoiceOptions({ name, label, options, selected, onSelect, disabled = false }: { name: string; label: string; options: readonly BillingOption[]; selected: string; onSelect: (id: string) => void; disabled?: boolean }) {
  return (
    <div className={styles.options} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.id} className={styles.option} data-selected={option.id === selected}>
          <input type="radio" name={name} value={option.id} checked={option.id === selected} disabled={disabled} onChange={() => onSelect(option.id)} />
          <span className={styles.radio} aria-hidden="true" />
          <BillingChoiceText choice={option} showDefault />
        </label>
      ))}
    </div>
  );
}
