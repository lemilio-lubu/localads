"use client";

import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import Button from "../../components/atoms/button";
import TextButton from "../../components/atoms/text-button";
import TextLink from "../../components/atoms/text-link";
import BillingChoiceOptions from "../../components/molecules/billing-choice-options";
import Checkbox from "../../components/molecules/checkbox";
import FormError from "../../components/molecules/form-error";
import BillingProfileForm, { type BillingProfileValues } from "../../components/organisms/billing-profile-form";
import ModalShell from "../../components/organisms/modal-shell";
import { addBillingProfile, billingChoices, defaultBillingChoice, OWN_BILLING_DATA, setDefaultBillingProfile, type BillingBook } from "../../lib/billing-profiles-api";
import { focusOnMount, MAX_BILLING_PROFILES, withDefault } from "./billing-book-state";
import styles from "./billing-profile-picker.module.css";

type Props = {
  open: boolean;
  clientId: string;
  book: BillingBook;
  selected: string;
  lead: string;
  onClose: () => void;
  onChoose: (choiceId: string, book: BillingBook) => void;
};

export default function BillingProfilePicker(props: Props) {
  if (typeof document === "undefined") return null;
  return createPortal(<ModalShell open={props.open} labelledBy="billing-picker-title" className={styles.modal} onClose={props.onClose}>
    {props.open && <div className={styles.boundary} onSubmit={(event) => event.stopPropagation()}><PickerBody {...props} /></div>}
  </ModalShell>, document.body);
}

function PickerBody({ clientId, book, selected, lead, onClose, onChoose }: Props) {
  const [view, setView] = useState<"list" | "form">("list");
  const [returning, setReturning] = useState(false);
  const [pending, setPending] = useState(selected);
  const [makeDefault, setMakeDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isAlreadyDefault = pending === defaultBillingChoice(book);
  const full = book.profiles.length >= MAX_BILLING_PROFILES;

  async function confirm() {
    if (busy) return;
    if (!makeDefault || isAlreadyDefault) { onChoose(pending, book); return; }
    setBusy(true); setError("");
    try {
      await setDefaultBillingProfile(clientId, pending);
      onChoose(pending, withDefault(book, pending));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No pudimos cambiar los datos que usas siempre");
      setBusy(false);
    }
  }

  async function save(values: BillingProfileValues, alsoDefault: boolean) {
    setBusy(true); setError("");
    try {
      const created = await addBillingProfile(clientId, values, alsoDefault);
      const added = { ...book, profiles: [...book.profiles, created] };
      onChoose(created.id, alsoDefault ? withDefault(added, created.id) : added);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No pudimos guardar los datos");
      setBusy(false);
    }
  }

  if (view === "form") return <div className={styles.body}>
    <TextButton size="body-sm" tone="inherit" underline="hover" className={styles.back} disabled={busy} onClick={() => { setView("list"); setReturning(true); setError(""); }}><ArrowLeft size={16} aria-hidden="true" />volver a la lista</TextButton>
    <header className={styles.header}><h2 id="billing-picker-title" tabIndex={-1} ref={focusOnMount}>Facturar con otros datos</h2><p>Se guardan en tu libreta para las próximas recargas.</p></header>
    <BillingProfileForm submitLabel="guardar y usar" submitting={busy} error={error} offerMakeDefault onSubmit={(values, alsoDefault) => void save(values, alsoDefault)} />
  </div>;

  return <div className={styles.body}>
    <header className={styles.header}><h2 id="billing-picker-title" tabIndex={-1} ref={view === "list" && returning ? focusOnMount : undefined}>¿A quién facturamos?</h2><p>{lead}</p></header>
    <BillingChoiceOptions name="billing-choice" label="Datos de facturación" options={billingChoices(book)} selected={pending} disabled={busy} onSelect={(id) => { setPending(id); setError(""); }} />
    {full
      ? <p className={styles.full}>Tu libreta ya tiene {MAX_BILLING_PROFILES} datos guardados. Archiva alguno en <TextLink href="/cuenta/facturacion" size="inherit">Mi cuenta, facturación</TextLink> para añadir otros.</p>
      : <button type="button" className={styles.add} disabled={busy} onClick={() => { setView("form"); setError(""); }}><Plus size={18} aria-hidden="true" />facturar con otros datos</button>}
    <FormError message={error} />
    <div className={styles.footer}>
      {isAlreadyDefault ? <span /> : <Checkbox checked={makeDefault} onChange={setMakeDefault}>usar siempre estos datos</Checkbox>}
      <div className={styles.actions}>
        <Button variant="ghost" disabled={busy} onClick={onClose}>cancelar</Button>
        <Button variant="elevated" disabled={busy} onClick={() => void confirm()}>{busy ? "Guardando…" : pending === OWN_BILLING_DATA ? "usar tus datos" : "usar estos datos"}</Button>
      </div>
    </div>
  </div>;
}
