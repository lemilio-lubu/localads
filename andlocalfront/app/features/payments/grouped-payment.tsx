"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ModalShell from "../../components/organisms/modal-shell";
import Button from "../../components/atoms/button";
import Checkbox from "../../components/molecules/checkbox";
import TextButton from "../../components/atoms/text-button";
import PaymentAccountPanel from "./payment-account-panel";
import { getMyPayablePayments, uploadGroupedPaymentReceipt, type PayablePayment } from "../../lib/recharges-api";
import { dueLabel, formatAmount, formatDay } from "../../lib/format";
import type { VerificationRealtimeEvent } from "../../lib/transaction-realtime";
import { subscribeRealtime } from "../../lib/realtime-socket";
import styles from "./grouped-payment.module.css";

/* Suma en centavos: sumar importes con decimales en coma flotante deja
   restos como 2326.2799999. */
function totalOf(payments: readonly PayablePayment[]) {
  return payments.reduce((cents, payment) => cents + Math.round(payment.expectedAmount * 100), 0) / 100;
}

/* Cuántas sucursales distintas hay entre estos pagos. */
const branchCount = (payments: readonly PayablePayment[]) => new Set(payments.map((payment) => payment.clientId)).size;

/**
 * Encima de la lista de un cliente pospago, la invitación a pagar juntas las
 * recargas que debe, y la ventana para hacerlo con una sola transferencia.
 * Solo aparece con dos o más por pagar. `refresh` cambia cuando la pantalla vuelve a pedir sus datos.
 *
 * `clientId`: la sucursal elegida, o null con «Todas»: entonces junta lo que
 * deben todas, y una transferencia puede cubrir varias sucursales.
 */
export default function GroupedPayment({ clientId, refresh, onPaid }: { clientId: string | null; refresh: number; onPaid: (paymentCode: string) => void }) {
  const [payments, setPayments] = useState<PayablePayment[]>([]);
  const [reloads, setReloads] = useState(0);
  const [preselected, setPreselected] = useState<string[] | null>(null);
  /* Cada apertura monta la ventana de nuevo, con la selección que pidió el botón. */
  const [opening, setOpening] = useState(0);
  const openWith = (ids: string[]) => { setPreselected(ids); setOpening((value) => value + 1); };

  useEffect(() => {
    let active = true;
    getMyPayablePayments(clientId ?? undefined).then((next) => { if (active) setPayments(next); }).catch(() => undefined);
    return () => { active = false; };
  }, [clientId, refresh, reloads]);
  /* Un pago aprobado o rechazado cambia lo que se debe. */
  useEffect(() => subscribeRealtime<VerificationRealtimeEvent>("verification:changed", () => setReloads((value) => value + 1)), []);

  /* Desde una sola recarga: es el resumen de lo que se debe, ahora que la
     lista no tiene una sección aparte. Con una se paga ella sola (el mismo
     flujo, N = 1). La tarjeta habla de pagar, no de deber, para no leerse como
     un permiso de pedir más recargas. */
  if (payments.length === 0) return null;
  const single = payments.length === 1;
  return <>
    <section className={styles.summary} aria-labelledby="pay-together-title">
      <div className={styles.copy}>
        <p id="pay-together-title" className={styles.debt}>Tienes {single ? "1 recarga" : `${payments.length} recargas`} por pagar{branchCount(payments) > 1 ? ` en ${branchCount(payments)} sucursales` : ""} · <strong>{formatAmount(totalOf(payments))}</strong></p>
        <p className={styles.hint}>{single ? "Págala con una transferencia y sube su comprobante." : "Puedes pagarlas juntas con una sola transferencia."}</p>
      </div>
      <Button size="compact" className={styles.pay} onClick={() => openWith(payments.map((payment) => payment.paymentId))}>{single ? "pagar" : "pagar juntas"}</Button>
    </section>
    <GroupedPaymentModal
      key={opening}
      payments={payments}
      preselected={preselected}
      onClose={() => setPreselected(null)}
      onPaid={(paymentCode) => { setPreselected(null); setReloads((value) => value + 1); onPaid(paymentCode); }}
    />
  </>;
}

function GroupedPaymentModal({ payments, preselected, onClose, onPaid }: { payments: PayablePayment[]; preselected: string[] | null; onClose: () => void; onPaid: (paymentCode: string) => void }) {
  const open = preselected !== null;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(preselected ?? []));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const chosen = useMemo(() => payments.filter((payment) => selected.has(payment.paymentId)), [payments, selected]);
  const total = totalOf(chosen);
  const allChosen = chosen.length === payments.length;
  /* Con varias sucursales, cada fila dice de cuál es. */
  const manyBranches = branchCount(payments) > 1;
  /* La referencia de pago es de una sucursal: la de la primera recarga
     elegida, que es también la dueña del comprobante en el servidor. */
  const payer = chosen[0]?.clientId;

  function toggle(id: string, checked: boolean) {
    setSelected((current) => { const next = new Set(current); if (checked) next.add(id); else next.delete(id); return next; });
  }

  async function send(file: File | null | undefined) {
    if (!file || chosen.length === 0) return;
    setUploading(true); setError("");
    try {
      const uploaded = await uploadGroupedPaymentReceipt(chosen.map((payment) => payment.paymentId), file);
      onPaid(uploaded.code);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "No fue posible cargar el comprobante");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  return <ModalShell open={open} labelledBy="grouped-payment-title" className={styles.modal} onClose={onClose}>
    <h2 id="grouped-payment-title">{payments.length > 1 ? "Pagar recargas" : "Pagar recarga"}</h2>
    <p className={styles.lead}>{payments.length > 1 ? "Elige qué recargas pagas, haz una sola transferencia por el total y sube su comprobante." : "Haz una transferencia por el total y sube su comprobante."}</p>
    {payments.length > 1 && <div className={styles.listHeader}>
      <span>{chosen.length} de {payments.length} elegidas</span>
      <TextButton onClick={() => setSelected(allChosen ? new Set() : new Set(payments.map((payment) => payment.paymentId)))}>{allChosen ? "quitar todas" : "elegir todas"}</TextButton>
    </div>}
    <ul className={styles.list}>
      {payments.map((payment) => <li key={payment.paymentId}>
        <Checkbox className={`${styles.row} ${manyBranches ? styles.withBranch : ""}`} checked={selected.has(payment.paymentId)} onChange={(checked) => toggle(payment.paymentId, checked)}>
          {manyBranches && <span className={styles.branch}>{payment.clientName}</span>}
          {/* La recarga se reconoce por su fecha: su código es interno y el del
              pago nace al subir esta transferencia. */}
          <span className={styles.code}>recarga del {formatDay(payment.createdAt)}</span>
          {payment.dueDate && <span className={`${styles.due} ${payment.status === "OVERDUE" ? styles.overdue : ""}`}>{dueLabel(payment.dueDate)}</span>}
          <strong className={styles.amount}>{formatAmount(payment.expectedAmount)}</strong>
        </Checkbox>
      </li>)}
    </ul>
    <p className={styles.total}><span>Total a transferir</span><strong>{formatAmount(total)}</strong></p>
    {chosen.length > 0 && <PaymentAccountPanel compact amount={total} clientId={payer} />}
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
