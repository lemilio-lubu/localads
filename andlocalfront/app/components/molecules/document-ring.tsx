import Image from "next/image";
import styles from "./document-ring.module.css";

const ring = { ready: "/figma/document-transfer.svg", pending: "/figma/document-invoice.svg" };

type DocumentRingProps = {
  label: string;
  caption: string;
  captionTitle?: string;
  onClick?: () => void;
  expanded?: boolean;
};

export default function DocumentRing({ label, caption, captionTitle, onClick, expanded }: DocumentRingProps) {
  return <button type="button" className={styles.action} disabled={!onClick} onClick={onClick} aria-expanded={expanded}>
    <span className={styles.circle}><Image src={onClick ? ring.ready : ring.pending} alt="" fill sizes="64px" /><span>{label}</span></span>
    <small title={captionTitle}>{caption}</small>
  </button>;
}
