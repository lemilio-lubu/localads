"use client";

import { KeyRound, LockKeyhole } from "lucide-react";
import { FormEvent, useState } from "react";
import Button from "../../components/atoms/button";
import { TextInput } from "../../components/atoms/text-field";
import FormField from "../../components/molecules/form-field";
import { changePassword } from "../../lib/auth-api";
import styles from "./password-form.module.css";

/* La política entera (claves comunes, que no contenga el correo) la aplica el
   backend con su propio mensaje; aquí solo se adelanta el largo. Sin reglas de
   mayúsculas o símbolos: una frase larga es más fuerte y se recuerda. */
const minimum = 12;

/** Cambiar la contraseña: el primer acceso (obligado) y «mi cuenta» usan el mismo formulario. */
export default function PasswordForm({ currentLabel, differentFrom, onDone }: { currentLabel: string; differentFrom: "actual" | "temporal"; onDone: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword.length < minimum) { setError(`La contraseña nueva necesita al menos ${minimum} caracteres.`); return; }
    if (newPassword === currentPassword) { setError(`La contraseña nueva debe ser distinta de la ${differentFrom}.`); return; }
    if (newPassword !== repeated) { setError("Las dos contraseñas no coinciden."); return; }
    setPending(true); setError("");
    try {
      await changePassword(currentPassword, newPassword);
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible cambiar la contraseña");
      setPending(false);
    }
  }

  return <form className={styles.form} onSubmit={submit} noValidate>
    <div className={styles.fields}>
      <FormField label={currentLabel} Icon={LockKeyhole}>
        {({ id }) => <TextInput id={id} type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => { setCurrentPassword(event.target.value); setError(""); }} autoFocus />}
      </FormField>
      <FormField label="Contraseña nueva" Icon={KeyRound}>
        {({ id }) => <TextInput id={id} type="password" autoComplete="new-password" value={newPassword} onChange={(event) => { setNewPassword(event.target.value); setError(""); }} />}
      </FormField>
      <FormField label="Repite la contraseña nueva" Icon={KeyRound}>
        {({ id }) => <TextInput id={id} type="password" autoComplete="new-password" value={repeated} onChange={(event) => { setRepeated(event.target.value); setError(""); }} />}
      </FormField>
    </div>
    <p className={styles.hint}>Al menos {minimum} caracteres, distinta de la {differentFrom}. Una frase de varias palabras funciona bien.</p>
    <p className={styles.error} role="alert" aria-live="polite">{error}</p>
    <Button variant="elevated" size="block" type="submit" disabled={pending}>{pending ? "guardando…" : "cambiar contraseña"}</Button>
  </form>;
}
