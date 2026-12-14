"use client";


import { Info } from "lucide-react";
import { useState } from "react";
import BillingRecipientSummary from "../../components/molecules/billing-recipient-summary";
import InlineNotice from "../../components/molecules/inline-notice";
import type { BillingChoiceState } from "../../lib/use-billing-choice";
import { closeSentence } from "./billing-book-state";
import BillingProfilePicker from "./billing-profile-picker";
import styles from "./recharge-bill-to.module.css";

type Props = { clientId: string; billing: BillingChoiceState; postpaid: boolean; creditOwner: string | null; lead: string; disabled?: boolean };

export default function RechargeBillTo({ clientId, billing, postpaid, creditOwner, lead, disabled = false }: Props) {
  const [picking, setPicking] = useState(false);
  const { book, choice } = billing;

  if (billing.error) return <div className={styles.billTo}><InlineNotice onRetry={billing.retry}>No pudimos cargar a quién se factura. Si recargas así, se usan los datos que tienes marcados para siempre.</InlineNotice></div>;
  if (!book || !choice) return <p className={styles.loading} role="status">Cargando a quién se factura…</p>;

  return <div className={styles.billTo}>
    <BillingRecipientSummary choice={choice} disabled={disabled} onChange={() => setPicking(true)} />
    {postpaid && !choice.own && <p className={styles.warning}><Info size={18} aria-hidden="true" /><span>La factura a crédito quedará a nombre de <b>{closeSentence(choice.name)}</b> El pago lo sigues haciendo tú, {closeSentence(creditOwner ? `dentro del crédito de ${creditOwner}` : "dentro de tu crédito")}</span></p>}
    <BillingProfilePicker open={picking} clientId={clientId} book={book} selected={choice.id} lead={lead} onClose={() => setPicking(false)} onChoose={(choiceId, nextBook) => { billing.choose(choiceId, nextBook); setPicking(false); }} />
  </div>;
}
