"use client";

import { Download, Hash, ShieldCheck } from "lucide-react";
import { FormEvent, useState } from "react";
import Button from "../../components/atoms/button";
import { TextArea } from "../../components/atoms/text-field";
import FormError from "../../components/molecules/form-error";
import FormField from "../../components/molecules/form-field";
import FormHeader from "../../components/molecules/form-header";
import form from "../../components/molecules/form-layout.module.css";
import ModalShell from "../../components/organisms/modal-shell";
import { importMetaAccounts, MAX_IMPORT_IDS, parseAccountIds, type ImportRow } from "../../lib/meta-ads-api";
import styles from "./meta-ads-modals.module.css";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/* Traer cuentas por su id, para las que el descubrimiento no lista. Cada una
   se comprueba con Meta: si alguna no se pudo leer, el modal se queda abierto
   diciendo cuál y por qué, en vez de cerrarse como si todo hubiera ido bien. */
export default function ImportAccountsModal({ onClose, onImported }: { onClose: () => void; onImported: (imported: number) => void }) {
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [problems, setProblems] = useState<ImportRow[]>([]);
  const { ids, unreadLines } = parseAccountIds(text);
  const tooMany = ids.length > MAX_IMPORT_IDS;
  const hint = !text.trim()
    ? "Uno por línea, separados por comas o las filas de un CSV."
    : `${plural(ids.length, "cuenta reconocida", "cuentas reconocidas")}${unreadLines ? ` · ${plural(unreadLines, "línea sin id", "líneas sin id")}` : ""}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ids.length || tooMany) return;
    setPending(true); setError(""); setProblems([]);
    try {
      const { results } = await importMetaAccounts(ids);
      const failed = results.filter((row) => row.outcome !== "IMPORTED");
      onImported(results.length - failed.length);
      if (failed.length) { setProblems(failed); setText(failed.map((row) => row.input).join("\n")); } else onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible importar las cuentas");
    } finally { setPending(false); }
  }

  return (
    <ModalShell open labelledBy="meta-import-title" className={styles.modal} onClose={onClose}>
      <FormHeader titleId="meta-import-title" Icon={Download} eyebrow="meta ads" title="Importar cuentas" />
      <form className={form.form} onSubmit={submit} noValidate>
        <FormField label="Ids de cuenta publicitaria" Icon={Hash} hint={hint} error={tooMany ? `Importa hasta ${MAX_IMPORT_IDS} cuentas por vez.` : undefined}>
          {({ id, describedBy, invalid }) => <TextArea id={id} className={styles.ids} value={text} rows={5} onChange={(event) => { setText(event.target.value); setError(""); }} placeholder="act_1234567890" spellCheck={false} autoComplete="off" aria-invalid={invalid} aria-describedby={describedBy} />}
        </FormField>
        {ids.length > 0 && !tooMany && <p className={styles.recognized}>{ids.join(", ")}</p>}
        {problems.length > 0 && <div className={styles.problems} role="alert">
          <p>{plural(problems.length, "cuenta no se pudo leer", "cuentas no se pudieron leer")}</p>
          <ul>{problems.map((row) => <li key={row.input}><strong>{row.externalAccountId ?? row.input}</strong> {row.message}</li>)}</ul>
        </div>}
        <FormError message={error} />
        <footer className={form.footer}>
          <p><ShieldCheck size={16} strokeWidth={1.75} aria-hidden="true" />Entran sin asignar: no se vinculan solas.</p>
          <div>
            <Button variant="ghost" onClick={onClose}>{problems.length ? "Cerrar" : "Cancelar"}</Button>
            <Button variant="elevated" size="cta" type="submit" disabled={!ids.length || tooMany || pending}>{pending ? "Importando…" : "Importar"}</Button>
          </div>
        </footer>
      </form>
    </ModalShell>
  );
}
