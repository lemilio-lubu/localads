import { Eye, EyeOff } from "lucide-react";
import styles from "./reveal-button.module.css";

export default function RevealButton({ expanded, controls, label, disabled = false, onClick }: { expanded: boolean; controls: string; label: string; disabled?: boolean; onClick: () => void }) {
  const Icon = expanded ? EyeOff : Eye;
  return <button type="button" className={styles.button} aria-expanded={expanded} aria-controls={controls} aria-label={label} title={expanded ? "ocultar datos" : "ver datos"} disabled={disabled} onClick={onClick}><Icon size={20} aria-hidden="true" /></button>;
}
