import Image from "next/image";
import styles from "./document-ring.module.css";

/* Un documento de la transacción como círculo con su nombre dentro y debajo
   qué es o por qué falta. El anillo dice si hay algo que abrir: verde si lo
   hay, gris si no. Antes cada documento tenía su color fijo —factura siempre
   gris, transferencia siempre verde— y una factura emitida parecía no
   disponible. Lo usan el detalle de una recarga y el del pago agrupado. */
const ring = { ready: "/figma/document-transfer.svg", pending: "/figma/document-invoice.svg" };

type DocumentRingProps = {
  label: string;
  caption: string;
  /* El texto completo cuando el pie va recortado (número de factura, archivo). */
  captionTitle?: string;
  /* Sin onClick no hay nada que abrir: el anillo va gris y el botón deshabilitado. */
  onClick?: () => void;
  expanded?: boolean;
};

export default function DocumentRing({ label, caption, captionTitle, onClick, expanded }: DocumentRingProps) {
  return <button type="button" className={styles.action} disabled={!onClick} onClick={onClick} aria-expanded={expanded}>
    <span className={styles.circle}><Image src={onClick ? ring.ready : ring.pending} alt="" fill sizes="64px" /><span>{label}</span></span>
    <small title={captionTitle}>{caption}</small>
  </button>;
}
