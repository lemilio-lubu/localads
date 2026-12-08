"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown, Layers } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import Avatar from "../../components/atoms/avatar";
import { popoverExitTransition, popoverTransition } from "../../design-system/motion";
import { useBranch } from "../../lib/branch-selection";
import type { Branch } from "../../lib/recharges-api";
import styles from "./branch-picker.module.css";

const typeLabel = (branch: Branch) => branch.accountType === "POSTPAGO" ? "pospago" : "prepago";

/* El filtro de sucursal de la cabecera: dice siempre qué se está viendo.
   «Todas las sucursales» va primero. En escritorio abre un menú bajo el
   botón; en el móvil, una lista que sube desde abajo (lo decide el CSS).
   Quien tiene una sola sucursal no lo ve. */
export default function BranchPicker() {
  const { branches, branch, select } = useBranch();
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const area = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!area.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [open]);

  if (branches.length < 2) return null;
  const company = branches.find((item) => item.company)?.company ?? null;
  const choose = (clientId: string | null) => { setOpen(false); select(clientId); };

  return <div className={styles.area} ref={area}>
    <button type="button" className={styles.trigger} aria-expanded={open} aria-haspopup="listbox" aria-controls={listId} onClick={() => setOpen((value) => !value)}>
      {branch ? <Avatar name={branch.name} /> : <AllIcon />}
      <span className={styles.label}><small>estás viendo</small><strong>{branch?.name ?? "Todas las sucursales"}</strong></span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <AnimatePresence initial={false}>
      {open && <>
        <motion.div key="dim" className={styles.dim} aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
        <motion.div
          key="menu"
          id={listId}
          className={styles.menu}
          role="listbox"
          aria-label="Qué sucursal ver"
          initial={reduceMotion ? false : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4, transition: popoverExitTransition }}
          transition={popoverTransition}
        >
          <span className={styles.grab} aria-hidden="true" />
          <p className={styles.sheetTitle}>¿Qué quieres ver?</p>
          <Option selected={!branch} name={null} title="Todas las sucursales" detail={`${company ? `${company} · ` : ""}${branches.length} sucursales`} onSelect={() => choose(null)} />
          <hr className={styles.divider} />
          {branches.map((item) => <Option key={item.clientId} selected={branch?.clientId === item.clientId} name={item.name} title={item.name} detail={typeLabel(item)} onSelect={() => choose(item.clientId)} />)}
        </motion.div>
      </>}
    </AnimatePresence>
  </div>;
}

/* «Todas» no lleva iniciales: con «Bogati S.A.» saldría «BS», como Bogati Sur. */
function AllIcon() {
  return <span className={styles.allIcon} aria-hidden="true"><Layers size={18} /></span>;
}

function Option({ selected, name, title, detail, onSelect }: { selected: boolean; name: string | null; title: string; detail: string; onSelect: () => void }) {
  return <button type="button" role="option" aria-selected={selected} className={styles.option} onClick={onSelect}>
    {name ? <Avatar name={name} /> : <AllIcon />}
    <span className={styles.optionText}><strong>{title}</strong><small>{detail}</small></span>
    {selected && <Check size={18} className={styles.check} aria-hidden="true" />}
  </button>;
}
