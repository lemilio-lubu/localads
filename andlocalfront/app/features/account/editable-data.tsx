"use client";

import { AtSign, LockKeyhole, UserRound } from "lucide-react";
import { type FormEvent, useState } from "react";
import Button from "../../components/atoms/button";
import { TextInput } from "../../components/atoms/text-field";
import FormError from "../../components/molecules/form-error";
import FormField from "../../components/molecules/form-field";
import { useAccountUser } from "../../lib/account-user";
import { validateTeamEmail, validateTeamName } from "../../lib/form-validation";
import { changeMyEmail, renameMe } from "../../lib/profile-api";
import section from "./section.module.css";
import styles from "./editable-data.module.css";

type Field = "name" | "email";

/** Nombre y acceso. Cada quien edita lo que le toca; lo demás lleva candado. */
export default function EditableData() {
  const { user } = useAccountUser();
  const [editing, setEditing] = useState<Field | null>(null);
  const [message, setMessage] = useState("");
  const accessLabel = user.username.includes("@") ? "correo de acceso" : "usuario de acceso";
  const edit = (field: Field) => { setMessage(""); setEditing(field); };
  const done = (text: string) => { setEditing(null); setMessage(text); };

  return <>
    <div className={styles.data}>
      {editing === "name"
        ? <NameForm onCancel={() => setEditing(null)} onDone={() => done("Nombre guardado.")} />
        : <Row label="nombre" value={user.displayName} onEdit={user.role === "CLIENT" ? undefined : () => edit("name")} />}
      {editing === "email"
        ? <EmailForm onCancel={() => setEditing(null)} onDone={() => done("Correo guardado. La próxima vez entra con el nuevo.")} />
        : <Row label={accessLabel} value={user.username} onEdit={user.role === "ADMIN" ? () => edit("email") : undefined} />}
    </div>
    <p className={section.message} role="status">{message}</p>
    {user.role === "CLIENT" && <p className={section.hint}>Para cambiar estos datos, escríbele a tu gestor.</p>}
    {user.role === "GESTOR" && <p className={section.hint}>Para cambiar tu correo, pídeselo a un administrador.</p>}
  </>;
}

function Row({ label, value, onEdit }: { label: string; value: string; onEdit?: () => void }) {
  return <dl className={section.row}>
    <div><dt>{label}</dt><dd>{value}</dd></div>
    {onEdit
      ? <Button variant="secondary" aria-label={`editar ${label}`} onClick={onEdit}>editar</Button>
      : <LockKeyhole size={18} role="img" aria-label="No se puede cambiar aquí" />}
  </dl>;
}

type FormProps = { onCancel: () => void; onDone: () => void };

function useSave(onDone: () => void) {
  const { reload } = useAccountUser();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function save(problem: string, change: () => Promise<void>) {
    if (problem) { setError(problem); return; }
    setPending(true); setError("");
    try {
      await change();
      await reload();
      onDone();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible guardar el cambio");
      setPending(false);
    }
  }
  return { pending, error, setError, save };
}

function NameForm({ onCancel, onDone }: FormProps) {
  const { user } = useAccountUser();
  const [name, setName] = useState(user.displayName);
  const { pending, error, setError, save } = useSave(onDone);
  function submit(event: FormEvent) { event.preventDefault(); void save(validateTeamName(name), () => renameMe(name)); }

  return <form className={styles.form} onSubmit={submit} onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }} noValidate>
    <FormField label="Nombre" Icon={UserRound}>
      {({ id }) => <TextInput id={id} value={name} maxLength={80} autoComplete="name" onChange={(event) => { setName(event.target.value); setError(""); }} disabled={pending} autoFocus />}
    </FormField>
    <FormError message={error} />
    <Actions pending={pending} onCancel={onCancel} />
  </form>;
}

function EmailForm({ onCancel, onDone }: FormProps) {
  const { user } = useAccountUser();
  const [email, setEmail] = useState(user.username.includes("@") ? user.username : "");
  const [password, setPassword] = useState("");
  const { pending, error, setError, save } = useSave(onDone);
  function submit(event: FormEvent) {
    event.preventDefault();
    void save(validateTeamEmail(email) || (password ? "" : "Escribe tu contraseña para confirmar."), () => changeMyEmail(email, password));
  }

  return <form className={styles.form} onSubmit={submit} onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }} noValidate>
    <FormField label="Correo de acceso" Icon={AtSign}>
      {({ id }) => <TextInput id={id} type="email" value={email} maxLength={120} autoComplete="username" autoCapitalize="none" spellCheck={false} onChange={(event) => { setEmail(event.target.value); setError(""); }} disabled={pending} autoFocus />}
    </FormField>
    <FormField label="Tu contraseña" Icon={LockKeyhole}>
      {({ id }) => <TextInput id={id} type="password" value={password} autoComplete="current-password" onChange={(event) => { setPassword(event.target.value); setError(""); }} disabled={pending} />}
    </FormField>
    <p className={section.hint}>Con este correo entras. Revísalo bien antes de guardar.</p>
    <FormError message={error} />
    <Actions pending={pending} onCancel={onCancel} />
  </form>;
}

function Actions({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
  return <div className={styles.actions}>
    <Button variant="ghost" onClick={onCancel} disabled={pending}>cancelar</Button>
    <Button type="submit" disabled={pending}>{pending ? "guardando…" : "guardar"}</Button>
  </div>;
}
