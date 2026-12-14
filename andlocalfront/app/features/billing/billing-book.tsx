"use client";

import { Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "../../components/atoms/button";
import TextButton from "../../components/atoms/text-button";
import RevealButton from "../../components/atoms/reveal-button";
import BillingChoiceText from "../../components/molecules/billing-choice-text";
import BillingDetails from "../../components/molecules/billing-details";
import FormError from "../../components/molecules/form-error";
import LoadError from "../../components/molecules/load-error";
import BillingProfileForm, { type BillingProfileValues } from "../../components/organisms/billing-profile-form";
import { useAccountUser } from "../../lib/account-user";
import { addBillingProfile, archiveBillingProfile, billingChoices, getBillingBook, setDefaultBillingProfile, updateBillingProfile, type BillingBook as Book, type BillingChoice } from "../../lib/billing-profiles-api";
import { getMyBranches } from "../../lib/recharges-api";
import section from "../account/section.module.css";
import { billingBookLead, billingDetailRows, focusOnMount, MAX_BILLING_PROFILES, sharedBranchCount, withDefault, withoutProfile, withProfile } from "./billing-book-state";
import styles from "./billing-book.module.css";

type Loaded = { clientId: string; book: Book; lead: string; branchCount: number };
type Editing = { kind: "add" } | { kind: "edit"; id: string } | { kind: "archive"; id: string } | null;

export default function BillingBook() {
  const { user } = useAccountUser();
  if (user.role !== "CLIENT") return <section aria-labelledby="section-title"><header className={section.heading}><h2 id="section-title">Datos de facturación</h2><p>Solo las cuentas de cliente tienen datos de facturación.</p></header></section>;
  return <ClientBillingBook />;
}

function ClientBillingBook() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const returnFocus = useRef<string | null>(null);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setShown((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const [settled, setSettled] = useState(0);

  useEffect(() => {
    if (editing?.kind === "add" || editing?.kind === "edit") return;
    if (!returnFocus.current && settled === 0) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const key = editing?.kind === "archive" ? "confirm-archive" : returnFocus.current;
    const target = (key && document.querySelector<HTMLElement>(`[data-focus-key="${key}"]`)) || document.getElementById("section-title");
    target?.focus();
    if (editing === null) returnFocus.current = null;
  }, [editing, settled]);

  useEffect(() => {
    let active = true;
    getMyBranches()
      .then(async (branches) => {
        const first = branches[0];
        if (!first) throw new Error("Tu cuenta todavía no tiene una sucursal para facturar.");
        const book = await getBillingBook(first.clientId);
        const branchCount = sharedBranchCount(branches, first.company);
        if (active) { setLoaded({ clientId: first.clientId, book, lead: billingBookLead(first.company, branchCount, "account"), branchCount }); setLoadError(""); }
      })
      .catch((reason: unknown) => { if (active) setLoadError(reason instanceof Error ? reason.message : "No pudimos cargar tus datos de facturación"); });
    return () => { active = false; };
  }, [attempt]);

  const retry = useCallback(() => { setLoadError(""); setAttempt((value) => value + 1); }, []);

  async function run(change: (clientId: string, book: Book) => Promise<Book>, done: string) {
    if (!loaded || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const book = await change(loaded.clientId, loaded.book);
      setLoaded({ ...loaded, book });
      setEditing(null);
      setMessage(done);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No pudimos guardar el cambio");
    } finally {
      setBusy(false);
      setSettled((value) => value + 1);
    }
  }

  const save = (id: string | null) => (values: BillingProfileValues, makeDefault: boolean) => void run(async (clientId, book) => {
    if (id) return withProfile(book, await updateBillingProfile(clientId, id, values));
    const created = await addBillingProfile(clientId, values, makeDefault);
    return makeDefault ? withDefault(withProfile(book, created), created.id) : withProfile(book, created);
  }, id ? "Cambios guardados. Valen para las próximas recargas." : "Datos guardados en tu libreta.");

  const makeAlways = (choice: BillingChoice) => void run(async (clientId, book) => {
    await setDefaultBillingProfile(clientId, choice.id);
    return withDefault(book, choice.id);
  }, `Desde ahora cada recarga llega con ${choice.own ? "tus datos" : choice.name}.`);

  const archive = (choice: BillingChoice) => void run(async (clientId, book) => {
    await archiveBillingProfile(clientId, choice.id);
    return withoutProfile(book, choice.id);
  }, `Archivaste ${choice.name}. Las facturas ya pedidas no cambian.`);

  function open(next: Editing, from?: string) {
    if (from) returnFocus.current = from;
    setEditing(next); setError(""); setMessage("");
  }

  const heading = <header className={section.heading}><h2 id="section-title" tabIndex={-1}>Datos de facturación</h2><p>{loaded?.lead ?? "A quién se emiten las facturas de tus recargas."}</p></header>;

  if (loadError) return <section aria-labelledby="section-title">{heading}<LoadError className={styles.state} title="No pudimos cargar tus datos de facturación" message={loadError} frame="bare" onRetry={retry} /></section>;
  if (!loaded) return <section aria-labelledby="section-title">{heading}<p className={`${section.hint} ${styles.state}`} aria-busy="true">Cargando tus datos de facturación…</p></section>;

  const { book } = loaded;
  const full = book.profiles.length >= MAX_BILLING_PROFILES;
  const locked = busy || editing !== null;
  const profileOf = (id: string) => book.profiles.find((profile) => profile.id === id);

  return <section aria-labelledby="section-title">
    {heading}
    <ul className={styles.book}>
      {billingChoices(book).map((choice) => {
        const profile = choice.own ? null : profileOf(choice.id);
        if (editing?.kind === "edit" && editing.id === choice.id && profile) return <li key={choice.id} className={styles.editing}>
          <h3 className={styles.formTitle} tabIndex={-1} ref={focusOnMount}>Editar {choice.name}</h3>
          <BillingProfileForm initial={profile} submitLabel="guardar cambios" submitting={busy} error={error} onSubmit={save(choice.id)} onCancel={() => open(null)} />
        </li>;
        const expanded = shown.has(choice.id);
        const detailsId = `billing-details-${choice.id}`;
        return <li key={choice.id} className={styles.entry}>
          <div className={styles.entryHead}>
            <BillingChoiceText choice={choice} showDefault showOther={false} showEmail={false} />
            <RevealButton expanded={expanded} controls={detailsId} label={`${expanded ? "ocultar" : "ver"} los datos de ${choice.name}`} onClick={() => toggle(choice.id)} />
          </div>
          {expanded && <div className={styles.entryDetails}>
            <BillingDetails id={detailsId} rows={billingDetailRows(choice, book.branchEmails)} />
            {choice.own && <p className={styles.ownNote}>¿Cambiaron? Pídeselo a tu gestor.</p>}
          </div>}
          {editing?.kind === "archive" && editing.id === choice.id
            ? <div className={styles.confirm} role="group" aria-label={`Archivar ${choice.name}`}>
                <p>¿Archivar estos datos? Las facturas ya pedidas no cambian.</p>
                <div><Button variant="danger" size="compact" disabled={busy} data-focus-key="confirm-archive" onClick={() => archive(choice)}>{busy ? "archivando…" : "archivar"}</Button><Button variant="ghost" size="compact" disabled={busy} ref={focusOnMount} onClick={() => open(null)}>cancelar</Button></div>
                <FormError message={error} />
              </div>
            : <div className={styles.actions}>
                {!choice.isDefault && <TextButton disabled={locked} aria-label={`usar siempre ${choice.name}`} data-focus-key={`always-${choice.id}`} onClick={() => { returnFocus.current = `always-${choice.id}`; makeAlways(choice); }}>usar siempre</TextButton>}
                {!choice.own && <TextButton disabled={locked} data-focus-key={`edit-${choice.id}`} aria-label={`editar ${choice.name}`} onClick={() => open({ kind: "edit", id: choice.id }, `edit-${choice.id}`)}>editar</TextButton>}
                {!choice.own && <TextButton disabled={locked} data-focus-key={`archive-${choice.id}`} className={styles.danger} aria-label={`archivar ${choice.name}`} onClick={() => open({ kind: "archive", id: choice.id }, `archive-${choice.id}`)}>archivar</TextButton>}
              </div>}
        </li>;
      })}
    </ul>
    {editing?.kind === "add"
      ? <div className={styles.adding}>
          <h3 className={styles.formTitle} tabIndex={-1} ref={focusOnMount}>Añadir datos de facturación</h3>
          <BillingProfileForm submitLabel="guardar" submitting={busy} error={error} offerMakeDefault onSubmit={save(null)} onCancel={() => open(null)} />
        </div>
      : full
        ? <p className={section.hint}>Tu libreta ya tiene {MAX_BILLING_PROFILES} datos guardados. Archiva alguno para añadir otros.</p>
        : <button type="button" className={styles.add} data-focus-key="add" disabled={locked} onClick={() => open({ kind: "add" }, "add")}><Plus size={18} aria-hidden="true" />añadir datos de facturación</button>}
    {editing === null && <FormError message={error} />}
    <p className={`${section.message} ${styles.message}`} role="status">{message}</p>
  </section>;
}
