"use client";

import { Building2, FileText, KeyRound, UserRound } from "lucide-react";
import { FormEvent, useState } from "react";
import Button from "../../components/atoms/button";
import { TextInput } from "../../components/atoms/text-field";
import FormError from "../../components/molecules/form-error";
import Field from "../../components/molecules/form-field";
import FormHeader from "../../components/molecules/form-header";
import form from "../../components/molecules/form-layout.module.css";
import Section from "../../components/molecules/form-section";
import ModalShell from "../../components/organisms/modal-shell";
import type { AdminClient } from "../../lib/admin-clients-api";
import { convertToCompany, type AdminCompany } from "../../lib/admin-companies-api";
import clientStyles from "./client-form-modal.module.css";
import styles from "./company-form-modal.module.css";

type Props = { client: AdminClient; onClose: () => void; onConverted: (company: AdminCompany) => void };

/* Para el cliente que ya existe y abre otra sucursal: pasa a ser la primera,
   con todo lo suyo, y sigue entrando con su correo y su contraseña. */
export default function ConvertCompanyModal({ client, onClose, onConverted }: Props) {
  const [name, setName] = useState(client.name);
  /* Hasta ahora sus facturas salían con su nombre: es el punto de partida. */
  const [legalName, setLegalName] = useState(client.name);
  const [branchName, setBranchName] = useState(client.name);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const nameError = name.trim().length < 2 ? "Escribe el nombre de la empresa." : "";
  const legalNameError = legalName.trim().length < 2 ? "Escribe la razón social, como aparece en el RUC." : "";
  const branchError = branchName.trim().length < 2 ? "Escribe el nombre de esta sucursal." : "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (nameError || legalNameError || branchError) return;
    setPending(true); setError("");
    try {
      onConverted(await convertToCompany({ clientId: client.id, name: name.trim(), legalName: legalName.trim(), ...(branchName.trim() !== client.name && { branchName: branchName.trim() }) }));
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible convertir el cliente");
    } finally { setPending(false); }
  }

  return (
    <ModalShell open labelledBy="convert-title" className={clientStyles.modal} onClose={onClose}>
      <FormHeader titleId="convert-title" Icon={Building2} eyebrow="empresa" title={`Convertir ${client.name} en empresa`} subtitle="Para que una sola persona entre a varias sucursales" />
      <form className={`${form.form} ${styles.layout}`} onSubmit={submit} noValidate>
        <Section title="La empresa">
          <div className={form.grid}>
            <Field label="Nombre de la empresa" Icon={Building2} error={submitted ? nameError : undefined}>
              {({ id, describedBy, invalid }) => <TextInput id={id} value={name} onChange={(event) => { setName(event.target.value); setError(""); }} maxLength={80} aria-invalid={invalid} aria-describedby={describedBy} />}
            </Field>
            <Field label="Razón social" Icon={FileText} error={submitted ? legalNameError : undefined} hint="A este nombre salen las facturas de todas sus sucursales">
              {({ id, describedBy, invalid }) => <TextInput id={id} value={legalName} onChange={(event) => { setLegalName(event.target.value); setError(""); }} maxLength={300} aria-invalid={invalid} aria-describedby={describedBy} />}
            </Field>
            <Field label="Esta cuenta pasa a llamarse" Icon={UserRound} error={submitted ? branchError : undefined} hint="Será su primera sucursal">
              {({ id, describedBy, invalid }) => <TextInput id={id} value={branchName} onChange={(event) => { setBranchName(event.target.value); setError(""); }} maxLength={80} placeholder={`Ej. ${client.name} Matriz`} aria-invalid={invalid} aria-describedby={describedBy} />}
            </Field>
          </div>
        </Section>
        <Section title="Qué pasa">
          <p className={form.sectionNote}>Nada se mueve: saldo, plataformas, recargas, pagos y facturas siguen en esta cuenta. Después añades las demás sucursales desde la lista con «añadir sucursal».</p>
        </Section>
        <FormError message={error} />
        <footer className={form.footer}>
          <p><KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />Sigue entrando con su correo y su contraseña de siempre.</p>
          <div>
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button variant="elevated" size="cta" type="submit" disabled={pending}>{pending ? "Convirtiendo…" : "Convertir en empresa"}</Button>
          </div>
        </footer>
      </form>
    </ModalShell>
  );
}
