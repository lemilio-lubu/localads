"use client";

import Image from "next/image";

import { useEffect, useMemo, useRef, useState } from "react";
import AccountShell from "./account-shell";
import DateCell from "./components/atoms/date-cell";
import InvoiceDetailModal from "./features/payments/invoice-detail-modal";
import GroupedPayment from "./features/payments/grouped-payment";
import PaymentDetailModal from "./features/payments/payment-detail-modal";
import PlatformPill from "./components/atoms/platform-pill";
import StatusPill from "./components/atoms/status-pill";
import type { AccountType, AdvertisingPlatform } from "./design-system/types";
import { getMyPayments, getMyTransactionDetail, type ClientTransactionDetail, type PaymentGroup, type TransactionListItem } from "./lib/recharges-api";
import { dueLabel, formatAmount, formatClock, formatDateTime, formatDay } from "./lib/format";
import { paymentStatusLabel, rechargeStatusLabel } from "./lib/status-labels";
import type { VerificationRealtimeEvent } from "./lib/transaction-realtime";
import { usePlatformUpdates } from "./lib/use-platform-updates";
import { subscribeRealtime } from "./lib/realtime-socket";
import InlineNotice from "./components/molecules/inline-notice";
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
  /* El código del pago recién enviado: el cliente lo necesita ahora, para
     pasárselo al gestor. Va con la sucursal en la que se envió: si cambia de
     sucursal deja de verse, y otra transferencia lo sustituye. */
  const [sentPayment, setSentPayment] = useState<{ code: string; clientId: string | null } | null>(null);
  const sentPaymentCode = sentPayment && sentPayment.clientId === (clientId ?? null) ? sentPayment.code : null;
  const paymentSent = (code: string) => { setSentPayment({ code, clientId: clientId ?? null }); setReloads((value) => value + 1); };
  const [platform, setPlatform] = useState<AdvertisingPlatform | null>(null);
  const [groups, setGroups] = useState<PaymentGroup[]>([]);
  const [knownPlatforms, setKnownPlatforms] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<ClientTransactionDetail | null>(null);
  const detailRef = useRef(detail);
  const [payment, setPayment] = useState<PaymentGroup | null>(null); const [returnTo, setReturnTo] = useState<PaymentGroup | null>(null);
  const [loading, setLoading] = useState(true); const [detailLoading, setDetailLoading] = useState(false); const [error, setError] = useState("");

  useEffect(() => { detailRef.current = detail; }, [detail]);

  /* La plataforma también la filtra el servidor: filtrar solo la página dejaba
     páginas vacías y contaba mal. */
  const filters = useMemo(() => ({ page: pageNumber, limit: PAGE_SIZE, search: search || undefined, from: fromDate || undefined, to: toDate || undefined, clientId, platform: platform ? platform.toUpperCase() as TransactionListItem["platforms"][number] : undefined }), [pageNumber, search, fromDate, toDate, clientId, platform]);

  useEffect(() => { let active = true; getMyPayments(filters).then((result) => { if (active) { setGroups(result.items); if (!filters.platform) setKnownPlatforms((current) => new Set([...current, ...result.items.flatMap((group) => group.recharges).flatMap((item) => item.platforms.map((value) => value.toLowerCase()))])); setPageInfo({ totalItems: result.totalItems, totalPages: result.totalPages }); setUpdatedAt(new Date()); setError(""); } }).catch((reason: unknown) => { if (active) setError(describeError(reason)); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [clientId, revision, reloads, filters]);
  const detailId = detail?.id;
  useEffect(() => { if (!detailId) return; let active = true; getMyTransactionDetail(detailId).then((next) => { if (active) setDetail(next); }).catch(() => undefined); return () => { active = false; }; }, [clientId, detailId, revision]);

  /* Una verificación aprobada o rechazada puede juntar o separar recargas de
     un pago, así que la lista se vuelve a pedir entera; el detalle abierto se
     actualiza al momento. La reconexión y el sondeo los cubre usePlatformUpdates. */
  useEffect(() => {
    let active = true;
    const stop = subscribeRealtime<VerificationRealtimeEvent>("verification:changed", (event) => {
      setDetail((current) => current?.id === event.transactionId ? {
        ...current,
        rechargeStatus: event.rechargeStatus,
        payment: current.payment ? { ...current.payment, status: event.paymentStatus } : null,
        verification: { status: event.status, reviewReason: event.reason, updatedAt: event.occurredAt },
      } : current);
      setReloads((value) => value + 1);
      if (detailRef.current?.id === event.transactionId) {
        void getMyTransactionDetail(event.transactionId).then((transaction) => { if (active) setDetail((current) => current?.id === event.transactionId ? transaction : current); }).catch(() => undefined);
      }
    });
    return () => { active = false; stop(); };
  }, [clientId]);
  // Ofrecer solo lo que el cliente tiene: filtrar por una plataforma sin
  // recargas solo produce un vacio sin explicacion. Se recuerdan las vistas sin
  // filtro, para que elegir una no haga desaparecer las otras.
  const availablePlatforms = useMemo(() => (["meta", "google", "tiktok"] as const).filter((item) => knownPlatforms.has(item) || platform === item), [knownPlatforms, platform]);
  const hasFilters = Boolean(query.trim() || fromDate || toDate || platform);
  function clearFilters() { setFromDate(""); setToDate(""); setPlatform(null); setQuery(""); setPageNumber(1); }
  const rangeLabel = useMemo(() => {
    if (!pageInfo.totalItems) return "0 transacciones";
    const first = (pageNumber - 1) * PAGE_SIZE + 1;
    return `${first}-${Math.min(first + groups.length - 1, pageInfo.totalItems)} de ${pageInfo.totalItems}`;
  }, [pageInfo.totalItems, pageNumber, groups.length]);
  /* Cambiar de plataforma también vuelve a la primera página. */
  function togglePlatform(item: AdvertisingPlatform) { setPlatform((current) => current === item ? null : item); setPageNumber(1); }
  /* Cualquier cambio de filtro vuelve a la primera página. */
  function changeQuery(value: string) { setQuery(value); setPageNumber(1); }
  function changeFrom(value: string) { setFromDate(value); setPageNumber(1); }
  function changeTo(value: string) { setToDate(value); setPageNumber(1); }

  /* La fila de una recarga: igual en «por pagar» que en un pago de una sola
     recarga, donde el código es el de su transferencia. */
  const rechargeRow = (item: TransactionListItem) => <article key={item.id} className={styles.invoiceRow}>
    {showBranch && <button type="button" className={styles.branchTag} onClick={() => select(item.clientId)} title={`Ver solo ${item.clientName}`}>{item.clientName}</button>}
    <DateCell value={item.createdAt} />
    <div className={`${styles.cell} ${styles.codeCell}`}><strong><Image src="/figma/money.svg" alt="" width={16} height={16} /> código</strong>
      {item.paymentCode ? <CopyCode code={item.paymentCode} tone="muted" size="body" /> : <span className={styles.noPaymentCode}>por pagar</span>}
    </div>
    <ListCell className={styles.cell} label="inversión / total"><span className={styles.amount}>{formatAmount(item.pautaAmount)}</span><span className={styles.totalDue}>a pagar {formatAmount(item.totalAmount)}</span></ListCell>
    <ListCell className={styles.cell} label="recarga / pago"><div className={styles.statuses}><StatusPill tone={rechargeStatusTone(item.rechargeStatus)}>{rechargeStatusLabel(item.rechargeStatus)}</StatusPill>{Boolean(item.pausedDetails) && <StatusPill tone="neutral">{`${item.pausedDetails} en stop`}</StatusPill>}<StatusPill tone={paymentStatusTone(item.paymentStatus)}>{paymentStatusLabel(item.paymentStatus)}</StatusPill></div>
      {item.dueDate && (item.paymentStatus === "IN_CREDIT" || item.paymentStatus === "OVERDUE") &&
        <span className={`${styles.dueDate} ${item.paymentStatus === "OVERDUE" ? styles.dueOverdue : ""}`}>{dueLabel(item.dueDate)}</span>}
    </ListCell>
    <div className={styles.platforms} aria-label="Plataformas">{item.platforms.map((value) => <PlatformPill key={value} platform={value.toLowerCase() as AdvertisingPlatform} size="compact" />)}</div>
    <RowDetailLink className={styles.detailsLink} disabled={detailLoading} onClick={() => void openDetail(item.id)}>ver detalles</RowDetailLink>
  </article>;

  /* Una transferencia que cubre varias recargas: una sola fila con su código,
     lo pagado y el estado del pago; debajo, a la vista y sin desplegar nada,
     cada recarga con su propio estado y su fecha. */
  const groupRow = (group: PaymentGroup) => {
    const platforms = [...new Set(group.recharges.flatMap((item) => item.platforms))];
    const branchCount = new Set(group.recharges.map((item) => item.clientId)).size;
    return <article key={group.key} className={`${styles.invoiceRow} ${styles.groupRow}`} aria-label={`Pago ${group.paymentCode ?? ""} de ${group.recharges.length} recargas`}>
      {/* Como las demás filas: de qué sucursal es, o de cuántas. */}
      {showBranch && (branchCount === 1
        ? <button type="button" className={styles.branchTag} onClick={() => select(group.recharges[0]!.clientId)} title={`Ver solo ${group.recharges[0]!.clientName}`}>{group.recharges[0]!.clientName}</button>
        : <span className={styles.branchTag}>{branchCount} sucursales</span>)}
      <DateCell value={group.date} />
      <div className={`${styles.cell} ${styles.codeCell}`}><strong><Image src="/figma/money.svg" alt="" width={16} height={16} /> código</strong>
        {group.paymentCode && <CopyCode code={group.paymentCode} tone="muted" size="body" />}
      </div>
      <ListCell className={styles.cell} label="pagado"><span className={styles.amount}>{formatAmount(group.totalAmount)}</span>{!showBranch && branchCount > 1 && <span className={styles.groupBranches}>{branchCount} sucursales</span>}</ListCell>
      <ListCell className={styles.cell} label="pago"><div className={styles.statuses}><StatusPill tone={paymentStatusTone(group.paymentStatus)}>{paymentStatusLabel(group.paymentStatus)}</StatusPill></div></ListCell>
      <div className={styles.platforms} aria-label="Plataformas">{platforms.map((value) => <PlatformPill key={value} platform={value.toLowerCase() as AdvertisingPlatform} size="compact" />)}</div>
      {/* Un solo «ver detalles»: el de la fila es el del pago, que es la transacción. */}
      <RowDetailLink className={styles.detailsLink} onClick={() => setPayment(group)}>ver detalles</RowDetailLink>
      <ul className={styles.groupRecharges} aria-label="Recargas de este pago">
        {group.recharges.map((item) => <li key={item.id} className={styles.groupRecharge}>
          <span className={styles.groupRechargeWhat}>{item.platforms.map((value) => <PlatformPill key={value} platform={value.toLowerCase() as AdvertisingPlatform} size="compact" collapsible />)}<span>{showBranch || branchCount > 1 ? item.clientName : "recarga"} · {formatDay(item.createdAt)}</span></span>
          <span className={styles.groupRechargeAmount}>{formatAmount(item.totalAmount)}</span>
          {/* Con su etiqueta: sola, «Aprobada» se leía como el pago aprobado
              aunque el pago siguiera en revisión. */}
          <span className={styles.groupRechargeStatus}><small>recarga</small><StatusPill tone={rechargeStatusTone(item.rechargeStatus)}>{rechargeStatusLabel(item.rechargeStatus)}</StatusPill></span>
        </li>)}
      </ul>
    </article>;
  };

  /* «ver recarga» desde el detalle del pago: al cerrar la recarga se vuelve al
     pago, que es de donde se venía. */
  function openRechargeFromPayment(id: string) { setReturnTo(payment); setPayment(null); void openDetail(id); }
  function closeDetail() { setDetail(null); if (returnTo) { setPayment(returnTo); setReturnTo(null); } }

  async function openDetail(id: string) { setDetailLoading(true); setError(""); try { setDetail(await getMyTransactionDetail(id)); } catch (reason) { setError(reason instanceof Error ? reason.message : "No fue posible cargar el detalle"); } finally { setDetailLoading(false); } }

  return <>
    <section className={styles.invoiceModule} aria-labelledby="transactions-heading">
      <h1 id="transactions-heading" className={styles.srOnly}>Mis transacciones</h1>
      {/* Solo pospago debe recargas ya hechas; en prepago cada recarga se paga
          al pedirla. Con «Todas», una transferencia puede cubrir varias sucursales. */}
      {(branch ? accountType === "flex" : branches.some((item) => item.accountType === "POSTPAGO")) && <GroupedPayment clientId={branch?.clientId ?? null} refresh={revision + reloads} onPaid={paymentSent} />}
      {/* El aviso no trae margen propio (InlineNotice se usa en muchos sitios); la
          separación con el buscador es la misma que deja «pagar juntas». */}
      {sentPaymentCode && <div className={styles.sentNotice}><InlineNotice>Recibimos tu transferencia. Código del pago: <CopyCode code={sentPaymentCode} tone="strong" size="body" /></InlineNotice></div>}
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
          {availablePlatforms.length > 0 && <fieldset className={styles.filterGroup}><legend>plataforma</legend>{availablePlatforms.map((item) => <ToggleChip key={item} className={styles.platformFilter} indicator="content" pressed={platform === item} onClick={() => togglePlatform(item)}><PlatformPill platform={item} size="filter" active={platform === item} /></ToggleChip>)}</fieldset>}
        </div>
      </div>
      <div className={styles.listMeta}>
        <span className={styles.metaRange}>{rangeLabel}{hasFilters && <TextButton onClick={clearFilters}>limpiar filtros</TextButton>}</span>
        <span>{updatedAt ? `actualizado a las ${formatClock(updatedAt)}` : "consultando…"}</span>
      </div>
      {/* Una sola lista por fecha. Lo que se debe lo resume «pagar» arriba; aquí
          cada recarga sin pagar va en su fila, y una transferencia que cubre
          varias recargas es una sola fila (el pago es la transacción). */}
      <div className={styles.invoiceList} aria-live="polite" aria-busy={loading || detailLoading}>
        {groups.map((group) => group.recharges.length === 1 ? rechargeRow(group.recharges[0]!) : groupRow(group))}
        {loading && <p className={styles.emptyState}>Cargando transacciones…</p>}
        {!loading && error && <LoadError title="No pudimos cargar tus recargas" message={error} frame="bare" text="neutral" onRetry={() => setReloads((value) => value + 1)} />}
        {!loading && !error && groups.length === 0 && (
          !hasFilters
            ? <div className={styles.emptyState}>
                <p><strong>Aún no tienes recargas</strong></p>
                <p>Cuando hagas tu primera recarga aparecerá aquí, con su factura y su estado de pago.</p>
                <EmptyAction href={href(`/${accountType}`)}>hacer una recarga</EmptyAction>
              </div>
            : <div className={styles.emptyState}>
                <p><strong>Ninguna recarga coincide con estos filtros</strong></p>
                <EmptyAction onClick={clearFilters}>limpiar filtros</EmptyAction>
              </div>
        )}
      </div>

      <Pagination page={pageNumber} totalPages={pageInfo.totalPages} disabled={loading} label="Paginación de recargas" onChange={setPageNumber} />
    </section>
    <PaymentDetailModal payment={payment} onClose={() => setPayment(null)} onOpenRecharge={openRechargeFromPayment} />
    <InvoiceDetailModal transaction={detail} onClose={closeDetail} onReceiptUploaded={(code) => { setDetail(null); setReturnTo(null); paymentSent(code); }} />
  </>;
}
