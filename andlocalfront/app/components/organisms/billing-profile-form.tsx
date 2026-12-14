"use client";

import { BadgeCheck, IdCard, Mail, MapPin, Phone, UserRound } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import Button from "../atoms/button";
import { TextInput } from "../atoms/text-field";
import Checkbox from "../molecules/checkbox";
import FormError from "../molecules/form-error";
import Field, { fieldStyles } from "../molecules/form-field";
import form from "../molecules/form-layout.module.css";
import { normalizeRuc, rucKind, validateBillingProfileFields, type BillingProfileField } from "../../lib/form-validation";
import styles from "./billing-profile-form.module.css";

export type BillingProfileValues = { ruc: string; name: string; email: string; address?: string; phone?: string };

type Props = {
  initial?: { ruc: string; name: string; email: string; address: string | null; phone: string | null };
  submitLabel: string;
  submitting: boolean;
  error: string;
  offerMakeDefault?: boolean;
  onSubmit: (values: BillingProfileValues, makeDefault: boolean) => void;
  onCancel?: () => void;
};

export default function BillingProfileForm({ initial, submitLabel, submitting, error, offerMakeDefault = false, onSubmit, onCancel }: Props) {
  const [values, setValues] = useState({ ruc: initial?.ruc ?? "", name: initial?.name ?? "", email: initial?.email ?? "", address: initial?.address ?? "", phone: initial?.phone ?? "" });
  const [makeDefault, setMakeDefault] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<BillingProfileField, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [rejected, setRejected] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { if (rejected > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [rejected]);
  const errors = validateBillingProfileFields(values);
  const shown = (field: BillingProfileField) => (submitted || touched[field]) ? errors[field] : undefined;
  const touch = (field: BillingProfileField) => () => setTouched((current) => ({ ...current, [field]: true }));
  const change = (field: BillingProfileField) => (event: { target: { value: string } }) => setValues((current) => ({ ...current, [field]: event.target.value }));
  const kind = rucKind(values.ruc);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (submitting) return;
    if (Object.keys(errors).length > 0) { setRejected((value) => value + 1); return; }
    const address = values.address.trim();
    const phone = values.phone.trim();
    onSubmit({ ruc: normalizeRuc(values.ruc), name: values.name.trim().replace(/\s+/g, " "), email: values.email.trim(), ...(address ? { address } : {}), ...(phone ? { phone } : {}) }, makeDefault);
  }

  return (
    <form ref={formRef} className={styles.form} onSubmit={submit} noValidate aria-busy={submitting}>
      <div className={form.grid}>
        <Field className={form.wide} label="RUC" Icon={IdCard} error={shown("ruc")} hint={kind ? <span className={fieldStyles.valid}><BadgeCheck size={14} aria-hidden="true" />{kind} · 13/13 dígitos</span> : `${normalizeRuc(values.ruc).length}/13 dígitos`}>
          {({ id, describedBy, invalid }) => <TextInput id={id} className={fieldStyles.mono} value={values.ruc} onChange={change("ruc")} onBlur={touch("ruc")} inputMode="numeric" autoComplete="off" maxLength={17} placeholder="1791122334001" aria-invalid={invalid} aria-describedby={describedBy} />}
        </Field>
        <Field className={form.wide} label="Nombre o razón social" Icon={UserRound} error={shown("name")}>
          {({ id, describedBy, invalid }) => <TextInput id={id} value={values.name} onChange={change("name")} onBlur={touch("name")} maxLength={300} autoComplete="organization" placeholder="Ej. Inversiones Duarte Cía. Ltda." aria-invalid={invalid} aria-describedby={describedBy} />}
        </Field>
        <Field className={form.wide} label="Correo" Icon={Mail} error={shown("email")} hint="Aquí llega la factura.">
          {({ id, describedBy, invalid }) => <TextInput id={id} type="email" value={values.email} onChange={change("email")} onBlur={touch("email")} maxLength={120} autoComplete="email" placeholder="contabilidad@empresa.ec" aria-invalid={invalid} aria-describedby={describedBy} />}
        </Field>
        <Field label="Dirección (opcional)" Icon={MapPin} error={shown("address")}>
          {({ id, describedBy, invalid }) => <TextInput id={id} value={values.address} onChange={change("address")} onBlur={touch("address")} maxLength={300} autoComplete="street-address" placeholder="Av. Amazonas N35-17, Quito" aria-invalid={invalid} aria-describedby={describedBy} />}
        </Field>
        <Field label="Teléfono (opcional)" Icon={Phone} error={shown("phone")}>
          {({ id, describedBy, invalid }) => <TextInput id={id} type="tel" value={values.phone} onChange={change("phone")} onBlur={touch("phone")} maxLength={20} autoComplete="tel" placeholder="0991234567" aria-invalid={invalid} aria-describedby={describedBy} />}
        </Field>
      </div>
      <FormError message={error} />
      <div className={styles.footer}>
        {offerMakeDefault ? <Checkbox checked={makeDefault} onChange={setMakeDefault}>usar siempre estos datos</Checkbox> : <span />}
        <div className={styles.actions}>
          {onCancel && <Button variant="ghost" onClick={onCancel} disabled={submitting}>cancelar</Button>}
          <Button variant="elevated" type="submit" disabled={submitting}>{submitting ? "Guardando…" : submitLabel}</Button>
        </div>
      </div>
    </form>
  );
}
