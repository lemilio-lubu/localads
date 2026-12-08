"use client";

import Image from "next/image";

import { useEffect, useMemo, useRef, useState } from "react";
import AccountShell from "./account-shell";
import DateCell from "./components/atoms/date-cell";
import InvoiceDetailModal from "./features/payments/invoice-detail-modal";
import GroupedPayment from "./features/payments/grouped-payment";
import PlatformPill from "./components/atoms/platform-pill";
import StatusPill from "./components/atoms/status-pill";
import type { AccountType, AdvertisingPlatform } from "./design-system/types";
import { getMyTransactionDetail, getMyTransactions, type ClientTransactionDetail, type TransactionListItem } from "./lib/recharges-api";
import { dueLabel, formatAmount, formatClock, formatDateTime } from "./lib/format";
import { paymentStatusLabel, rechargeStatusLabel } from "./lib/status-labels";
import type { VerificationRealtimeEvent } from "./lib/transaction-realtime";
import { usePlatformUpdates } from "./lib/use-platform-updates";
import { subscribeRealtime } from "./lib/realtime-socket";
import CopyCode from "./components/molecules/copy-code";
import styles from "./invoices-dashboard.module.css";
import { paymentStatusTone, rechargeStatusTone } from "./lib/status-tone";
import SearchField from "./components/molecules/search-field";
import Pagination from "./components/molecules/pagination";
import LoadError from "./components/molecules/load-error";
import TextButton from "./components/atoms/text-button";
import EmptyAction from "./components/atoms/empty-action";
import RowDetailLink from "./components/atoms/row-detail-link";
import { TextInput } from "./components/atoms/text-field";
import ToggleChip from "./components/atoms/toggle-chip";
import ListCell from "./components/atoms/list-cell";
import { useBranch, useBranchHref } from "./lib/branch-selection";

const formatDate = formatDateTime;
/** Traduce el fallo a algo accionable: el texto crudo del navegador no ayuda. */
function describeError(reason: unknown) {
  const raw = reason instanceof Error ? reason.message : "";
  if (!raw || /failed to fetch|networkerror|load failed/i.test(raw)) {
    return "No pudimos conectar con el servidor. Revisa tu conexión y vuelve a intentarlo.";
  }
  return raw;
}
const PAGE_SIZE = 20;

export default function InvoicesDashboard({ accountType }: { accountType: AccountType }) {
  return <AccountShell accountType={accountType} activePage="invoices" contentSize="wide"><InvoicesContent accountType={accountType} /></AccountShell>;
}

/* Con «Todas las sucursales» la lista las junta y cada fila dice de cuál es;
   con una, se ve como siempre. */
function InvoicesContent({ accountType }: { accountType: AccountType }) {
  const revision = usePlatformUpdates();
  const { branch, branches, select } = useBranch();
  const href = useBranchHref();
  const clientId = branch?.clientId;
  const showBranch = branches.length > 1 && !branch;
  const [fromDate, setFromDate] = useState(""); const [toDate, setToDate] = useState("");
  const [query, setQuery] = useState(""); const [search, setSearch] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInfo, setPageInfo] = useState({ totalItems: 0, totalPages: 1 });
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  /* La búsqueda y las fechas van al servidor: filtrar solo lo cargado ponía un
     techo invisible de 50 transacciones. */
  useEffect(() => { const timer = window.setTimeout(() => setSearch(query.trim()), 300); return () => window.clearTimeout(timer); }, [query]);
  const [reloads, setReloads] = useState(0);
  const [platform, setPlatform] = useState<AdvertisingPlatform | null>(null);
  const [transactions, setTransactions] = useState<TransactionListItem[]>([]);
  const [detail, setDetail] = useState<ClientTransactionDetail | null>(null);
  const detailRef = useRef(detail);
  const [loading, setLoading] = useState(true); const [detailLoading, setDetailLoading] = useState(false); const [error, setError] = useState("");

  useEffect(() => { detailRef.current = detail; }, [detail]);

  const filters = useMemo(() => ({ page: pageNumber, limit: PAGE_SIZE, search: search || undefined, from: fromDate || undefined, to: toDate || undefined, clientId }), [pageNumber, search, fromDate, toDate, clientId]);
  const filtersRef = useRef(filters);
  useEffect(() => { filtersRef.current = filters; }, [filters]);

  useEffect(() => { let active = true; getMyTransactions(filters).then((page) => { if (active) { setTransactions(page.items); setPageInfo({ totalItems: page.totalItems, totalPages: page.totalPages }); setUpdatedAt(new Date()); setError(""); } }).catch((reason: unknown) => { if (active) setError(describeError(reason)); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [clientId, revision, reloads, filters]);
  const detailId = detail?.id;
  useEffect(() => { if (!detailId) return; let active = true; getMyTransactionDetail(detailId).then((next) => { if (active) setDetail(next); }).catch(() => undefined); return () => { active = false; }; }, [clientId, detailId, revision]);

  /* La reconexión y el sondeo ya los cubre usePlatformUpdates; aquí solo se
     aplica el cambio de verificación al momento, sin esperar a la recarga. */
  useEffect(() => {
    let active = true;
    const stop = subscribeRealtime<VerificationRealtimeEvent>("verification:changed", (event) => {
      setTransactions((current) => current.map((item) => item.id === event.transactionId ? { ...item, rechargeStatus: event.rechargeStatus, paymentStatus: event.paymentStatus } : item));
      setDetail((current) => current?.id === event.transactionId ? {
        ...current,
        rechargeStatus: event.rechargeStatus,
        payment: current.payment ? { ...current.payment, status: event.paymentStatus } : null,
        verification: { status: event.status, reviewReason: event.reason, updatedAt: event.occurredAt },
      } : current);
      void getMyTransactions(filtersRef.current).then((page) => { if (active) { setTransactions(page.items); setPageInfo({ totalItems: page.totalItems, totalPages: page.totalPages }); } }).catch(() => undefined);
      if (detailRef.current?.id === event.transactionId) {
        void getMyTransactionDetail(event.transactionId).then((transaction) => { if (active) setDetail((current) => current?.id === event.transactionId ? transaction : current); }).catch(() => undefined);
      }
    });
    return () => { active = false; stop(); };
  }, [clientId]);
  // Ofrecer solo lo que el cliente tiene: filtrar por una plataforma sin
  // recargas solo produce un vacio sin explicacion.
  const availablePlatforms = useMemo(() => {
    const present = new Set(transactions.flatMap((item) => item.platforms.map((value) => value.toLowerCase())));
    return (["meta", "google", "tiktok"] as const).filter((item) => present.has(item));
  }, [transactions]);
  const hasFilters = Boolean(query.trim() || fromDate || toDate || platform);
  function clearFilters() { setFromDate(""); setToDate(""); setPlatform(null); setQuery(""); setPageNumber(1); }
  const visible = useMemo(() => transactions.filter((item) => !platform || item.platforms.includes(platform.toUpperCase() as TransactionListItem["platforms"][number])), [platform, transactions]);
  const rangeLabel = useMemo(() => {
    if (!pageInfo.totalItems) return "0 recargas";
    const first = (pageNumber - 1) * PAGE_SIZE + 1;
    return `${first}-${Math.min(first + transactions.length - 1, pageInfo.totalItems)} de ${pageInfo.totalItems}`;
  }, [pageInfo.totalItems, pageNumber, transactions.length]);
  /* Cualquier cambio de filtro vuelve a la primera página. */
  function changeQuery(value: string) { setQuery(value); setPageNumber(1); }
  function changeFrom(value: string) { setFromDate(value); setPageNumber(1); }
  function changeTo(value: string) { setToDate(value); setPageNumber(1); }

  async function openDetail(id: string) { setDetailLoading(true); setError(""); try { setDetail(await getMyTransactionDetail(id)); } catch (reason) { setError(reason instanceof Error ? reason.message : "No fue posible cargar el detalle"); } finally { setDetailLoading(false); } }

  return <>
    <section className={styles.invoiceModule} aria-labelledby="transactions-heading">
      <h1 id="transactions-heading" className={styles.srOnly}>Mis transacciones</h1>
      {/* Solo pospago debe recargas ya hechas; en prepago cada recarga se paga al pedirla. */}
      {accountType === "flex" && branch && <GroupedPayment clientId={branch.clientId} refresh={revision + reloads} onPaid={() => setReloads((value) => value + 1)} />}
      {/* Pagar varias sucursales con una transferencia llega más adelante:
          por ahora se paga una sucursal cada vez. */}
      {showBranch && branches.some((item) => item.accountType === "POSTPAGO") && <p className={styles.branchHint}>Para pagar varias recargas juntas, elige una sucursal arriba.</p>}
      <div className={styles.toolbar}>
        <SearchField value={query} onChange={changeQuery} placeholder="Buscar por código" placeholderTone="muted" />
        <div className={styles.filters}>
          {/* Un rango, no dos campos sueltos: el guion dice lo que decían «desde» y
              «hasta», que costaban 90px de los 117 que sobraban. Los nombres siguen
              existiendo para quien navega con lector de pantalla. */}
          <fieldset className={styles.filterGroup}><legend>fecha</legend>
            <TextInput surface="filled" shape="pill" size="button" type="date" aria-label="Desde" value={fromDate} onChange={(event) => changeFrom(event.target.value)} />
            <span className={styles.rangeDash} aria-hidden="true">–</span>
            <TextInput surface="filled" shape="pill" size="button" type="date" aria-label="Hasta" value={toDate} onChange={(event) => changeTo(event.target.value)} />
          </fieldset>
          {availablePlatforms.length > 0 && <fieldset className={styles.filterGroup}><legend>plataforma</legend>{availablePlatforms.map((item) => <ToggleChip key={item} className={styles.platformFilter} indicator="content" pressed={platform === item} onClick={() => setPlatform((current) => current === item ? null : item)}><PlatformPill platform={item} size="filter" active={platform === item} /></ToggleChip>)}</fieldset>}
        </div>
      </div>
      <div className={styles.listMeta}>
        <span className={styles.metaRange}>{rangeLabel}{hasFilters && <TextButton onClick={clearFilters}>limpiar filtros</TextButton>}</span>
        <span>{updatedAt ? `actualizado a las ${formatClock(updatedAt)}` : "consultando…"}</span>
      </div>
      <div className={styles.invoiceList} aria-live="polite" aria-busy={loading || detailLoading}>
        {visible.map((item) => <article key={item.id} className={`${styles.invoiceRow} ${showBranch ? styles.withBranch : ""}`}>
          <DateCell value={item.createdAt} />
          {showBranch && <button type="button" className={`${styles.cell} ${styles.branchCell}`} onClick={() => select(item.clientId)} title={`Ver solo ${item.clientName}`}><strong>sucursal</strong><span>{item.clientName}</span></button>}
          <div className={`${styles.cell} ${styles.codeCell}`}><strong><Image src="/figma/money.svg" alt="" width={16} height={16} /> código</strong>
            <CopyCode code={item.code} tone="muted" size="body" />
          </div>
          <ListCell className={styles.cell} label="inversión / total"><span className={styles.amount}>{formatAmount(item.pautaAmount)}</span><span className={styles.totalDue}>a pagar {formatAmount(item.totalAmount)}</span></ListCell>
          <ListCell className={styles.cell} label="recarga / pago"><div className={styles.statuses}><StatusPill tone={rechargeStatusTone(item.rechargeStatus)}>{rechargeStatusLabel(item.rechargeStatus)}</StatusPill>{Boolean(item.pausedDetails) && <StatusPill tone="neutral">{`${item.pausedDetails} en stop`}</StatusPill>}<StatusPill tone={paymentStatusTone(item.paymentStatus)}>{paymentStatusLabel(item.paymentStatus)}</StatusPill></div>
            {item.dueDate && (item.paymentStatus === "IN_CREDIT" || item.paymentStatus === "OVERDUE") &&
              <span className={`${styles.dueDate} ${item.paymentStatus === "OVERDUE" ? styles.dueOverdue : ""}`}>{dueLabel(item.dueDate)}</span>}
          </ListCell>
          <div className={styles.platforms} aria-label="Plataformas">{item.platforms.map((value) => <PlatformPill key={value} platform={value.toLowerCase() as AdvertisingPlatform} size="compact" />)}</div>
          <RowDetailLink className={styles.detailsLink} disabled={detailLoading} onClick={() => void openDetail(item.id)}>ver detalles</RowDetailLink>
        </article>)}
        {loading && <p className={styles.emptyState}>Cargando transacciones…</p>}
        {!loading && error && <LoadError title="No pudimos cargar tus recargas" message={error} frame="bare" text="neutral" onRetry={() => setReloads((value) => value + 1)} />}
        {!loading && !error && visible.length === 0 && (
          transactions.length === 0
            ? <div className={styles.emptyState}>
                <p><strong>Aún no tienes recargas</strong></p>
                <p>Cuando hagas tu primera recarga aparecerá aquí, con su factura y su estado de pago.</p>
                <EmptyAction href={href(`/${accountType}`)}>hacer una recarga</EmptyAction>
              </div>
            : <div className={styles.emptyState}>
                <p><strong>Ninguna recarga coincide con estos filtros</strong></p>
                <p>Tienes {transactions.length} {transactions.length === 1 ? "recarga registrada" : "recargas registradas"}.</p>
                <EmptyAction onClick={clearFilters}>limpiar filtros</EmptyAction>
              </div>
        )}
      </div>

      <Pagination page={pageNumber} totalPages={pageInfo.totalPages} disabled={loading} label="Paginación de recargas" onChange={setPageNumber} />
    </section>
    <InvoiceDetailModal accountType={accountType} transaction={detail} onClose={() => setDetail(null)} onReceiptUploaded={() => { setDetail(null); setReloads((value) => value + 1); }} />
  </>;
}
