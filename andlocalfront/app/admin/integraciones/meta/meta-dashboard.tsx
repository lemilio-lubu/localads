"use client";

import { ArrowRight, CircleOff, Download, Layers, Link2, RefreshCw, Unlink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import Button from "../../../components/atoms/button";
import EmptyAction from "../../../components/atoms/empty-action";
import StatusPill from "../../../components/atoms/status-pill";
import TextButton from "../../../components/atoms/text-button";
import { Select } from "../../../components/atoms/text-field";
import FormField, { SelectChevron } from "../../../components/molecules/form-field";
import InlineNotice from "../../../components/molecules/inline-notice";
import LoadError from "../../../components/molecules/load-error";
import MetricCard from "../../../components/molecules/metric-card";
import SearchField from "../../../components/molecules/search-field";
import SegmentedFilter, { type SegmentOption } from "../../../components/molecules/segmented-filter";
import ConfirmBindingsModal, { type BindingChoice } from "../../../features/meta-ads/confirm-bindings-modal";
import ImportAccountsModal from "../../../features/meta-ads/import-accounts-modal";
import { formatDateTime } from "../../../lib/format";
import { accountGroup, bindMetaAccounts, discoverMetaAccounts, getMetaAccounts, getMetaStatus, MAX_BINDINGS_PER_BATCH, pautaLabel, platformStatusLabel, suggestedPauta, type AccountGroup, type BindablePauta, type MetaAccount, type MetaCatalog, type MetaStatus } from "../../../lib/meta-ads-api";
import type { StatusTone } from "../../../lib/status-tone";
import { matchesSearch } from "../../../lib/text-search";
import styles from "./meta-dashboard.module.css";

/* Lo pendiente primero: esta pantalla se abre para repartir cuentas nuevas. */
const groupOrder: Record<AccountGroup, number> = { unassigned: 0, unreachable: 1, bound: 2 };
const nameOrder = new Intl.Collator("es", { sensitivity: "base", numeric: true });
const accountName = (account: MetaAccount) => account.name ?? account.externalAccountId;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const messageOf = (reason: unknown, fallback: string) => reason instanceof Error ? reason.message : fallback;

function connectionView(status: MetaStatus): { label: string; tone: StatusTone; detail: string } {
  const { connection } = status;
  if (connection.status === "DISABLED") return { label: "apagada", tone: "neutral", detail: "La lectura de Meta está apagada en el servidor (META_READ_ENABLED)." };
  if (connection.status === "ERROR") return { label: "con error", tone: "danger", detail: connection.error?.message ?? "No se pudo comprobar la conexión con Meta." };
  if (status.connector === "simulado") return { label: "simulada", tone: "warning", detail: "Son cuentas de prueba: este entorno no está conectado a Meta." };
  return { label: "conectada", tone: "success", detail: `Lee como ${connection.identity?.name ?? "usuario del sistema"}.` };
}

/* Integraciones > Meta Ads: qué cuentas publicitarias hay en Meta y de qué
   cliente es cada una. Se elige la pauta en la propia fila y se guardan
   varias juntas, después de revisar los pares. Vincular no mueve saldo. */
export default function MetaDashboard() {
  const [status, setStatus] = useState<MetaStatus | null>(null);
  const [statusError, setStatusError] = useState("");
  const [catalog, setCatalog] = useState<MetaCatalog | null>(null);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<AccountGroup | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [discoverError, setDiscoverError] = useState("");
  const [notice, setNotice] = useState("");
  const [importing, setImporting] = useState(false);
  /* Pauta elegida por cuenta, todavía sin guardar. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [binding, setBinding] = useState(false);
  const [bindError, setBindError] = useState("");

  /* Por separado: comprobar la credencial pregunta a Meta y puede tardar; el
     catálogo ya está guardado y no tiene por qué esperarla. */
  useEffect(() => {
    let active = true;
    getMetaStatus().then((data) => { if (active) { setStatus(data); setStatusError(""); } })
      .catch((reason: unknown) => { if (active) setStatusError(messageOf(reason, "No fue posible comprobar la conexión")); });
    getMetaAccounts().then((data) => { if (active) { setCatalog(data); setError(""); } })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason, "No fue posible consultar las cuentas")); });
    return () => { active = false; };
  }, [reloadToken]);

  const reload = () => setReloadToken((token) => token + 1);
  function retry() { setError(""); setStatusError(""); reload(); }

  const accounts = useMemo(() => catalog?.accounts ?? [], [catalog]);
  const pautas = useMemo(() => catalog?.bindablePautas ?? [], [catalog]);
  const loading = !catalog && !error;

  const count = (value: AccountGroup) => accounts.filter((account) => accountGroup(account) === value).length;
  const segments: SegmentOption<AccountGroup | null>[] = [
    { value: null, label: `todas ${accounts.length}`, Icon: Layers, tone: "neutral" },
    { value: "unassigned", label: `sin asignar ${count("unassigned")}`, Icon: Unlink, tone: "amber" },
    { value: "bound", label: `vinculadas ${count("bound")}`, Icon: Link2, tone: "brand" },
    { value: "unreachable", label: `sin acceso ${count("unreachable")}`, Icon: CircleOff, tone: "neutral" },
  ];

  const visible = useMemo(() => accounts
    .filter((account) => (!group || accountGroup(account) === group) && matchesSearch(query, account.name, account.externalAccountId, account.binding?.clientName))
    .sort((a, b) => groupOrder[accountGroup(a)] - groupOrder[accountGroup(b)] || nameOrder.compare(accountName(a), accountName(b))), [accounts, group, query]);
  const hasFilters = Boolean(query.trim() || group);
  function clearFilters() { setQuery(""); setGroup(null); }

  /* Solo cuentan las elecciones que siguen siendo posibles tras recargar: otra
     persona pudo vincular esa cuenta o esa pauta mientras tanto. */
  const choices: BindingChoice[] = accounts.flatMap((account) => {
    const pauta = accountGroup(account) === "unassigned" ? pautas.find((item) => item.pautaId === picked[account.externalAccountId]) : undefined;
    return pauta ? [{ account, pauta }] : [];
  });
  const taken = new Set(choices.map(({ pauta }) => pauta.pautaId));

  function pick(account: MetaAccount, pautaId: string) {
    setPicked((current) => ({ ...current, [account.externalAccountId]: pautaId }));
    setRowErrors((current) => ({ ...current, [account.externalAccountId]: "" }));
    setNotice("");
  }

  async function discover() {
    setDiscovering(true); setDiscoverError(""); setNotice("");
    try {
      const result = await discoverMetaAccounts();
      setNotice(`Meta lista ${plural(result.listed, "cuenta", "cuentas")}: ${plural(result.created, "nueva", "nuevas")}${result.noLongerAccessible ? ` y ${plural(result.noLongerAccessible, "que ya no se puede leer", "que ya no se pueden leer")}` : ""}.`);
      reload();
    } catch (reason) { setDiscoverError(messageOf(reason, "No fue posible descubrir cuentas")); }
    finally { setDiscovering(false); }
  }

  async function bind() {
    setBinding(true); setBindError("");
    const pending = [...choices];
    const failed: Record<string, string> = {};
    let bound = 0; let mismatched = 0;
    try {
      while (pending.length) {
        const batch = pending.splice(0, MAX_BINDINGS_PER_BATCH);
        const { results } = await bindMetaAccounts(batch.map(({ account, pauta }) => ({ externalMetaAccountId: account.externalAccountId, clientId: pauta.clientId, pautaId: pauta.pautaId })));
        for (const row of results) {
          if (row.outcome === "CREATED" || row.outcome === "UNCHANGED") { bound += 1; if (row.warnings.includes("EXTERNAL_ID_MISMATCH")) mismatched += 1; }
          else failed[row.externalMetaAccountId] = row.message ?? "No se pudo vincular";
        }
      }
      setPicked({}); setRowErrors(failed); setConfirming(false);
      const failures = Object.keys(failed).length;
      setNotice([
        bound ? `${plural(bound, "cuenta vinculada", "cuentas vinculadas")}.` : "",
        failures ? `${plural(failures, "no se pudo vincular", "no se pudieron vincular")}: el motivo está en su fila.` : "",
        mismatched ? `En ${plural(mismatched, "caso", "casos")} el cliente había escrito otro id en su pauta.` : "",
      ].filter(Boolean).join(" "));
    } catch (reason) { setBindError(messageOf(reason, "No fue posible vincular las cuentas")); }
    finally { setBinding(false); reload(); }
  }

  const connection = status && connectionView(status);
  const canRead = status !== null && status.connection.status !== "DISABLED";

  return (
    <div className={styles.module}>
      <section className={styles.connection} aria-label="Conexión con Meta" aria-busy={!status && !statusError}>
        <div>
          {connection && <><StatusPill tone={connection.tone}>{connection.label}</StatusPill><p>{connection.detail}</p></>}
          {!connection && !statusError && <p>Comprobando la conexión con Meta…</p>}
          {!connection && statusError && <p role="alert">{statusError} <TextButton size="inherit" onClick={retry}>reintentar</TextButton></p>}
          {catalog?.summary.lastVerifiedAt && <small>Última lectura: {formatDateTime(catalog.summary.lastVerifiedAt)}</small>}
        </div>
        {canRead && <div className={styles.connectionActions}>
          <Button variant="secondary" onClick={() => setImporting(true)}><Download size={16} aria-hidden="true" />importar ids</Button>
          <Button variant="secondary" onClick={() => void discover()} disabled={discovering}><RefreshCw size={16} aria-hidden="true" />{discovering ? "descubriendo…" : "descubrir cuentas"}</Button>
        </div>}
      </section>

      {discoverError && <InlineNotice onRetry={() => void discover()}>{discoverError}</InlineNotice>}
      {notice && <InlineNotice>{notice}</InlineNotice>}

      {accounts.length > 0 && <div className={styles.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Buscar por cuenta, id o cliente" placeholderTone="strong" />
        <div className={styles.filters}><SegmentedFilter label="Situación de la cuenta" options={segments} value={group} onChange={setGroup} /></div>
      </div>}

      <div className={styles.list} aria-live="polite" aria-busy={loading}>
        {catalog && visible.map((account) => <AccountRow key={account.id} account={account} pautas={pautas} taken={taken} picked={picked[account.externalAccountId] ?? ""} error={rowErrors[account.externalAccountId] ?? ""} onPick={(pautaId) => pick(account, pautaId)} />)}
        {loading && <><div className={`${styles.row} ${styles.skeleton}`} aria-hidden="true" /><div className={`${styles.row} ${styles.skeleton}`} aria-hidden="true" /></>}
        {!catalog && error && <LoadError title="No se pudieron cargar las cuentas" message={error} frame="card" onRetry={retry} />}
        {catalog && error && <InlineNotice onRetry={retry}>{error}</InlineNotice>}
        {catalog && !accounts.length && <div className={styles.message}>
          <p><strong>Todavía no hay cuentas de Meta</strong></p>
          <p>{canRead ? "Descúbrelas para traer las que tiene asignadas el usuario del sistema." : "Aparecerán aquí cuando la lectura de Meta esté encendida."}</p>
        </div>}
        {accounts.length > 0 && !visible.length && <div className={styles.message}>
          <p><strong>Ninguna cuenta coincide con estos filtros</strong></p>
          {hasFilters && <EmptyAction onClick={clearFilters}>limpiar filtros</EmptyAction>}
        </div>}
      </div>

      {choices.length > 0 && <div className={styles.pending} role="region" aria-label="Vínculos sin guardar">
        <p><strong>{choices.length}</strong> {choices.length === 1 ? "vínculo sin guardar" : "vínculos sin guardar"}</p>
        <Button variant="ghost" onClick={() => setPicked({})}>descartar</Button>
        <Button onClick={() => { setBindError(""); setConfirming(true); }}>revisar y vincular</Button>
      </div>}

      {importing && <ImportAccountsModal onClose={() => setImporting(false)} onImported={(imported) => { if (imported) setNotice(`${plural(imported, "cuenta importada", "cuentas importadas")}.`); reload(); }} />}
      {confirming && choices.length > 0 && <ConfirmBindingsModal choices={choices} pending={binding} error={bindError} onClose={() => { if (!binding) setConfirming(false); }} onConfirm={() => void bind()} />}
    </div>
  );
}

function AccountRow({ account, pautas, taken, picked, error, onPick }: { account: MetaAccount; pautas: readonly BindablePauta[]; taken: ReadonlySet<string>; picked: string; error: string; onPick: (pautaId: string) => void }) {
  const group = accountGroup(account);
  /* Una pauta elegida en otra fila deja de ofrecerse: el lote la rechazaría. */
  const options = pautas.filter((pauta) => pauta.pautaId === picked || !taken.has(pauta.pautaId));
  const value = options.some((pauta) => pauta.pautaId === picked) ? picked : "";
  const suggestion = suggestedPauta(account, options);
  return (
    <article className={styles.row} data-picked={Boolean(value)} aria-label={accountName(account)}>
      <div className={styles.identity}>
        <small>cuenta de meta</small>
        <strong>{accountName(account)}</strong>
        <em>{account.externalAccountId}</em>
      </div>
      <MetricCard label="moneda" valueSize={account.currency ? "regular" : "small"}>{account.currency ?? "sin datos"}</MetricCard>
      <MetricCard label="estado en meta" valueSize="small">{platformStatusLabel(account.platformStatus)}</MetricCard>
      <ArrowRight className={styles.link} size={20} aria-hidden="true" />
      <div className={styles.owner}>
        {account.binding && <>
          <small>cliente</small>
          <strong>{account.binding.clientName}</strong>
          <StatusPill tone={account.binding.status === "BILLING_ACTIVE" ? "success" : "neutral"}>{account.binding.status === "BILLING_ACTIVE" ? "descuenta consumo" : "solo analítica"}</StatusPill>
        </>}
        {group === "unreachable" && <p className={styles.unreachable}><strong>Meta no deja leerla.</strong> Asígnala al usuario del sistema en el Business Portfolio y vuelve a descubrir.</p>}
        {group === "unassigned" && (options.length
          ? <FormField label="vincular con" Icon={Link2} error={error || undefined} hint={suggestion && !value ? <TextButton onClick={() => onPick(suggestion.pautaId)}>usar {suggestion.clientName}: escribió este id</TextButton> : undefined}>
              {({ id, describedBy, invalid }) => <>
                <Select id={id} className={styles.select} value={value} onChange={(event) => onPick(event.target.value)} aria-label={`Vincular ${accountName(account)} con`} aria-invalid={invalid} aria-describedby={describedBy}>
                  <option value="">elige un cliente</option>
                  {options.map((pauta) => <option key={pauta.pautaId} value={pauta.pautaId}>{pautaLabel(pauta)}</option>)}
                </Select>
                <SelectChevron />
              </>}
            </FormField>
          : <><p className={styles.none}>No quedan pautas de Meta activas sin vincular.</p>{error && <p className={styles.unreachable} role="alert">{error}</p>}</>)}
      </div>
    </article>
  );
}
