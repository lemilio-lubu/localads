"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown, Layers } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Avatar from "../../components/atoms/avatar";
import { popoverExitTransition, popoverTransition } from "../../design-system/motion";
import { useBranch } from "../../lib/branch-selection";
import type { Branch } from "../../lib/recharges-api";
import styles from "./branch-picker.module.css";

const typeLabel = (branch: Branch) => branch.accountType === "POSTPAGO" ? "pospago" : "prepago";

function reveal(list: HTMLElement | null, option: HTMLElement | null | undefined) {
  if (!option) return;
  option.focus({ preventScroll: true });
  if (!list || list.scrollHeight <= list.clientHeight) return;
  const top = option.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientTop + list.scrollTop;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (top + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + option.offsetHeight - list.clientHeight;
}

export default function BranchPicker() {
  const { branches, branch, select } = useBranch();
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const area = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => reveal(menu.current, menu.current?.querySelector<HTMLElement>("[aria-selected='true']")));
    const close = (event: PointerEvent) => { if (!area.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      if (area.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [open]);

  function moveFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    const options = [...(menu.current?.querySelectorAll<HTMLElement>("[role='option']") ?? [])];
    const current = options.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: current < 0 ? 0 : current + 1, ArrowUp: current < 0 ? -1 : current - 1, Home: 0, End: options.length - 1 }[event.key];
    if (next === undefined || !options.length) return;
    event.preventDefault();
    reveal(menu.current, options[(next + options.length) % options.length]);
  }

  if (branches.length < 2) return null;
  const company = branches.find((item) => item.company)?.company ?? null;
  const choose = (clientId: string | null) => { setOpen(false); trigger.current?.focus({ preventScroll: true }); select(clientId); };

  return <div className={styles.area} ref={area}>
    <button ref={trigger} type="button" className={styles.trigger} aria-expanded={open} aria-haspopup="listbox" aria-controls={listId} onClick={() => setOpen((value) => !value)}>
      {branch ? <Avatar name={branch.name} kind="branch" /> : <AllIcon />}
      <span className={styles.label}><small>estás viendo</small><strong>{branch?.name ?? "Todas las sucursales"}</strong></span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <AnimatePresence initial={false}>
      {open && <>
        <motion.div key="dim" className={styles.dim} aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => { setOpen(false); trigger.current?.focus({ preventScroll: true }); }} />
        <motion.div
          key="menu"
          ref={menu}
          id={listId}
          className={styles.menu}
          onKeyDown={moveFocus}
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

function AllIcon() {
  return <span className={styles.allIcon} aria-hidden="true"><Layers size={18} /></span>;
}

function Option({ selected, name, title, detail, onSelect }: { selected: boolean; name: string | null; title: string; detail: string; onSelect: () => void }) {
  return <button type="button" role="option" aria-selected={selected} className={styles.option} onClick={onSelect}>
    {name ? <Avatar name={name} kind="branch" /> : <AllIcon />}
    <span className={styles.optionText}><strong>{title}</strong><small>{detail}</small></span>
    {selected && <Check size={18} className={styles.check} aria-hidden="true" />}
  </button>;
}
