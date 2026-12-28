"use client";

import { ArrowRight, ChartLine, Link2 } from "lucide-react";
import Button from "../../components/atoms/button";
import FormError from "../../components/molecules/form-error";
import FormHeader from "../../components/molecules/form-header";
import form from "../../components/molecules/form-layout.module.css";
import ModalShell from "../../components/organisms/modal-shell";
import { BILLING_CURRENCY, pautaLabel, type BindablePauta, type MetaAccount } from "../../lib/meta-ads-api";
import styles from "./meta-ads-modals.module.css";

export type BindingChoice = { account: MetaAccount; pauta: BindablePauta };

/* Un vínculo equivocado le mostraría a un cliente los datos de otro, y todavía
   no hay pantalla para cerrarlo: antes de guardar se leen los pares uno a uno. */
export default function ConfirmBindingsModal({ choices, pending, error, onClose, onConfirm }: { choices: readonly BindingChoice[]; pending: boolean; error: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <ModalShell open labelledBy="meta-bind-title" className={styles.modal} onClose={onClose}>
      <FormHeader titleId="meta-bind-title" Icon={Link2} eyebrow="meta ads" title={choices.length === 1 ? "Revisa el vínculo" : `Revisa los ${choices.length} vínculos`} subtitle="Comprueba que cada cuenta sea de ese cliente. Por ahora un vínculo no se puede deshacer desde aquí." />
      <div className={form.form}>
        <ul className={styles.pairs}>
          {choices.map(({ account, pauta }) => <li key={account.externalAccountId}>
            <div><strong>{account.name ?? account.externalAccountId}</strong><small>{account.externalAccountId}</small></div>
            <ArrowRight size={18} aria-label="se vincula con" role="img" />
            <div><strong>{pautaLabel(pauta)}</strong><small>pauta de Meta</small></div>
            {account.currency !== BILLING_CURRENCY && <p>Opera en {account.currency ?? "una moneda sin datos"}: se verán sus métricas, pero no se podrá descontar consumo en {BILLING_CURRENCY}.</p>}
          </li>)}
        </ul>
        <FormError message={error} />
        <footer className={form.footer}>
          <p><ChartLine size={16} strokeWidth={1.75} aria-hidden="true" />Solo analítica: vincular no descuenta saldo.</p>
          <div>
            <Button variant="ghost" onClick={onClose} disabled={pending}>Volver</Button>
            <Button variant="elevated" size="cta" onClick={onConfirm} disabled={pending}>{pending ? "Vinculando…" : "Vincular"}</Button>
          </div>
        </footer>
      </div>
    </ModalShell>
  );
}
