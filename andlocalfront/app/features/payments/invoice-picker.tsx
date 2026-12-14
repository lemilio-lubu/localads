"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronRight, FileText } from "lucide-react";
import { useEffect, useRef } from "react";
import type { PaymentGroup } from "../../lib/recharges-api";
import { formatAmount, shortInvoiceNumber } from "../../lib/format";
import { popoverExitTransition, popoverTransition } from "../../design-system/motion";
import styles from "./invoice-picker.module.css";

type Invoice = PaymentGroup["invoices"][number];
type Recharge = PaymentGroup["recharges"][number];

type InvoicePickerProps = {
  open: boolean;
  invoices: readonly Invoice[];
  recharges: readonly Recharge[];
  anchor: React.RefObject<HTMLElement | null>;
  onPick: (invoice: Invoice) => void;
  onClose: () => void;
};

export default function InvoicePicker({ open, invoices, recharges, anchor, onPick, onClose }: InvoicePickerProps) {
  const menu = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const pending = recharges.length - invoices.length;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !anchor.current?.contains(target)) onClose();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      onClose();
      anchor.current?.querySelector("button")?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => { document.removeEventListener("pointerdown", onPointerDown); window.removeEventListener("keydown", onKeyDown, true); };
  }, [open, anchor, onClose]);

  useEffect(() => { if (open) menu.current?.querySelector("button")?.focus(); }, [open]);

  return <AnimatePresence initial={false}>
    {open && <motion.div
      ref={menu}
      className={styles.menu}
      role="dialog"
      aria-label="Facturas de este pago"
      initial={reduceMotion ? false : { opacity: 0, transform: "translateY(-6px) scale(0.97)" }}
      animate={{ opacity: 1, transform: "translateY(0) scale(1)" }}
      exit={reduceMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, transform: "translateY(-4px) scale(0.98)", transition: popoverExitTransition }}
      transition={popoverTransition}
    >
      <p className={styles.heading}>{invoices.length} facturas de este pago</p>
      <ul>
        {invoices.map((invoice) => {
          const recharge = recharges.find((item) => item.id === invoice.transactionId);
          return <li key={invoice.transactionId}>
            <button type="button" onClick={() => onPick(invoice)}>
              <span className={styles.icon} aria-hidden="true"><FileText size={16} strokeWidth={1.75} /></span>
              <span className={styles.text}>
                <strong>{recharge?.clientName ?? "Factura"}</strong>
                <small title={invoice.invoiceNumber}>{[recharge?.platforms.map((value) => value.toLowerCase()).join(", "), shortInvoiceNumber(invoice.invoiceNumber)].filter(Boolean).join(" · ")}</small>
              </span>
              {recharge && <span className={styles.amount}>{formatAmount(recharge.totalAmount)}</span>}
              <ChevronRight className={styles.chevron} size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </li>;
        })}
      </ul>
      {pending > 0 && <p className={styles.note}>{pending === 1 ? "1 recarga todavía sin factura: llega al acreditarse." : `${pending} recargas todavía sin factura: llegan al acreditarse.`}</p>}
    </motion.div>}
  </AnimatePresence>;
}
