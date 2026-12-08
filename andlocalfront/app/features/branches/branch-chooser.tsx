"use client";

import { ChevronRight } from "lucide-react";
import Avatar from "../../components/atoms/avatar";
import type { Branch } from "../../lib/recharges-api";
import styles from "./branch-chooser.module.css";

/* Las acciones son de una sucursal: con «Todas» elegidas, antes de recargar o
   de ver cómo pagar se pregunta para cuál. Elegir una cambia el filtro. */
export default function BranchChooser({ title, question, branches, detail, onChoose, children }: { title: string; question: string; branches: readonly Branch[]; detail: (branch: Branch) => string; onChoose: (clientId: string) => void; children?: React.ReactNode }) {
  return <section className={styles.panel} aria-labelledby="branch-chooser-title">
    <h1 id="branch-chooser-title" className={styles.title}>{title}</h1>
    <p className={styles.question}>{question}</p>
    <div className={styles.list}>
      {branches.map((branch) => <button key={branch.clientId} type="button" className={styles.option} onClick={() => onChoose(branch.clientId)}>
        <Avatar name={branch.name} />
        <span className={styles.text}><strong>{branch.name}</strong><small>{detail(branch)}</small></span>
        <span className={styles.type} data-type={branch.accountType}>{branch.accountType === "POSTPAGO" ? "pospago" : "prepago"}</span>
        <ChevronRight size={20} aria-hidden="true" className={styles.arrow} />
      </button>)}
    </div>
    {children}
  </section>;
}

/* En el formulario de recarga, para quién es y cómo cambiarlo. */
export function RechargeDestination({ branch, onChange }: { branch: Branch; onChange: () => void }) {
  return <div className={styles.destination}>
    <Avatar name={branch.name} />
    <span className={styles.text}><small>recarga para</small><strong>{branch.name}</strong></span>
    <button type="button" className={styles.change} onClick={onChange}>cambiar</button>
  </div>;
}
