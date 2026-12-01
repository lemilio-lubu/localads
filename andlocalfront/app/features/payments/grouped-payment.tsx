"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ModalShell from "../../components/organisms/modal-shell";
import Button from "../../components/atoms/button";
import Checkbox from "../../components/molecules/checkbox";
import TextButton from "../../components/atoms/text-button";
import PaymentAccountPanel from "./payment-account-panel";
import { getMyPayablePayments, uploadGroupedPaymentReceipt, type PayablePayment } from "../../lib/recharges-api";
import { dueLabel, formatAmount } from "../../lib/format";
import type { VerificationRealtimeEvent } from "../../lib/transaction-realtime";
import { subscribeRealtime } from "../../lib/realtime-socket";
import styles from "./grouped-payment.module.css";

/* Suma en centavos: sumar importes con decimales en coma flotante deja
   restos como 2326.2799999. */
function totalOf(payments: readonly PayablePayment[]) {
  return payments.reduce((cents, payment) => cents + Math.round(payment.expectedAmount * 100), 0) / 100;
}
const overdueIds = (payments: readonly PayablePayment[]) => payments.filter((payment) => payment.status === "OVERDUE").map((payment) => payment.paymentId);

/**
 * Lo que debe un cliente pospago, encima de su lista de recargas, y la ventana
 * para pagar varias con una sola transferencia. Solo aparece si hay algo por
 * pagar. `refresh` cambia cuando la pantalla vuelve a pedir sus datos.
 */
export default function GroupedPayment({ refresh, onPaid }: { refresh: number; onPaid: () => void }) {
  const [payments, setPayments] = useState<PayablePayment[]>([]);
  const [reloads, setReloads] = useState(0);
  const [preselected, setPreselected] = useState<string[] | null>(null);
  /* Cada apertura monta la ventana de nuevo, con la selección que pidió el botón. */
  const [opening, setOpening] = useState(0);
  const openWith = (ids: string[]) => { setPreselected(ids); setOpening((value) => value + 1); };

  useEffect(() => {
    let active = true;
    getMyPayablePayments().then((next) => { if (active) setPayments(next); }).catch(() => undefined);
    return () => { active = false; };
  }, [refresh, reloads]);
  /* Un pago aprobado o rechazado cambia lo que se debe. */
  useEffect(() => subscribeRealtime<VerificationRealtimeEvent>("verification:changed", () => setReloads((value) => value + 1)), []);

  const overdue = overdueIds(payments);
  if (payments.length === 0) return null;
  return <>
    <section className={styles.summary} aria-labelledby="debt-summary-title">
      <p id="debt-summary-title" className={styles.debt}>
        <span>Debes <strong>{formatAmount(totalOf(payments))}</strong></span>
        <span className={overdue.length ? styles.overdue : styles.muted}>
          {overdue.length ? `${overdue.length} ${overdue.length === 1 ? "vencida" : "vencidas"}` : `${payments.length} por pagar`}
        </span>
      </p>
      <div className={styles.actions}>
        {overdue.length > 0 && <Button size="compact" onClick={() => openWith(overdue)}>pagar vencidas</Button>}
        <Button size="compact" variant={overdue.length ? "secondary" : "primary"} onClick={() => openWith(overdue)}>elegir cuáles</Button>
      </div>
    </section>
    <GroupedPaymentModal
      key={opening}
      payments={payments}
      preselected={preselected}
      onClose={() => setPreselected(null)}
      onPaid={() => { setPreselected(null); setReloads((value) => value + 1); onPaid(); }}
    />
  </>;
}

function GroupedPaymentModal({ payments, preselected, onClose, onPaid }: { payments: PayablePayment[]; preselected: string[] | null; onClose: () => void; onPaid: () => void }) {
  const open = preselected !== null;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(preselected ?? []));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const chosen = useMemo(() => payments.filter((payment) => selected.has(payment.paymentId)), [payments, selected]);
  const total = totalOf(chosen);
  const allChosen = chosen.length === payments.length;

  function toggle(id: string, checked: boolean) {
    setSelected((current) => { const next = new Set(current); if (checked) next.add(id); else next.delete(id); return next; });
  }

  async function send(file: File | null | undefined) {
    if (!file || chosen.length === 0) return;
    setUploading(true); setError("");
    try {
      await uploadGroupedPaymentReceipt(chosen.map((payment) => payment.paymentId), file);
      onPaid();
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "No fue posible cargar el comprobante");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  return <ModalShell open={open} labelledBy="grouped-payment-title" className={styles.modal} onClose={onClose}>
    <h2 id="grouped-payment-title">Pagar recargas</h2>
    <p className={styles.lead}>Elige qué recargas pagas, haz una sola transferencia por el total y sube su comprobante.</p>
    <div className={styles.listHeader}>
      <span>{chosen.length} de {payments.length} elegidas</span>
      <TextButton onClick={() => setSelected(allChosen ? new Set() : new Set(payments.map((payment) => payment.paymentId)))}>{allChosen ? "quitar todas" : "elegir todas"}</TextButton>
    </div>
    <ul className={styles.list}>
      {payments.map((payment) => <li key={payment.paymentId}>
        <Checkbox className={styles.row} checked={selected.has(payment.paymentId)} onChange={(checked) => toggle(payment.paymentId, checked)}>
          <span className={styles.code}>{payment.transactionCode}</span>
          {payment.dueDate && <span className={`${styles.due} ${payment.status === "OVERDUE" ? styles.overdue : ""}`}>{dueLabel(payment.dueDate)}</span>}
          <strong className={styles.amount}>{formatAmount(payment.expectedAmount)}</strong>
        </Checkbox>
      </li>)}
    </ul>
    <p className={styles.total}><span>Total a transferir</span><strong>{formatAmount(total)}</strong></p>
    {chosen.length > 0 && <PaymentAccountPanel compact amount={total} />}
    <div className={styles.upload}>
      <input ref={input} type="file" accept="image/png,image/jpeg,application/pdf" hidden onChange={(event) => void send(event.target.files?.[0])} />
      <Button size="block" variant="elevated" disabled={uploading || chosen.length === 0} onClick={() => input.current?.click()}>
        {uploading ? "Cargando…" : chosen.length === 0 ? "Elige al menos una recarga" : "Subir transferencia"}
      </Button>
      <small>JPG, PNG o PDF · hasta 5 MB</small>
      {error && <small role="alert" className={styles.error}>{error}</small>}
    </div>
  </ModalShell>;
}
