"use client";

import { CalendarClock, Layers, Wallet, UserMinus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import ToggleChip from "../../components/atoms/toggle-chip";
import DateCell from "../../components/atoms/date-cell";
import RowDetailLink from "../../components/atoms/row-detail-link";
import InvoiceDetailModal from "../../features/payments/invoice-detail-modal";
import UnissuedInvoices, { TransactionInvoiceIssue } from "../../features/payments/unissued-invoices";
import { getUnissuedInvoices, type UnissuedInvoice } from "../../lib/admin-invoices-api";
import { getCurrentUser } from "../../lib/auth-api";
import { usePlatformUpdates } from "../../lib/use-platform-updates";
import PlatformPill from "../../components/atoms/platform-pill";
import SegmentedFilter, { type SegmentOption } from "../../components/molecules/segmented-filter";
import StatusPill from "../../components/atoms/status-pill";
import type { AdvertisingPlatform } from "../../design-system/types";
import { completeTransaction, completeTransactionDetail, getAdminTransactionDetail, getAdminTransactionsPage, resumeTransactionDetail, startTransactionRecharge, type AdminTransactionDetail, type AdminTransactionFilters } from "../../lib/admin-recharges-api";
import type { TransactionListItem } from "../../lib/recharges-api";
import { dueLabel, formatAmount, formatClock } from "../../lib/format";
import { accountTypeLabel, invoiceStatusLabel, paymentStatusLabel, rechargeStatusLabel } from "../../lib/status-labels";
import CopyCode from "../../components/molecules/copy-code";
import styles from "./transactions-dashboard.module.css";
import { paymentStatusTone, rechargeStatusTone } from "../../lib/status-tone";
import SearchField from "../../components/molecules/search-field";
import DateRangeFilter from "../../components/molecules/date-range-filter";
import { apiDayRange, emptyDayRange, type DayRange } from "../../lib/date-range";
import Pagination from "../../components/molecules/pagination";
import { TextInput } from "../../components/atoms/text-field";
import Button from "../../components/atoms/button";
import TruncatedText from "../../components/atoms/truncated-text";
import ListCell from "../../components/atoms/list-cell";

const PAGE_SIZE = 20;

/* Mismo control segmentado que Clientes: el tipo de cuenta es excluyente y
   «todos» tiene que verse, no deducirse apagando el filtro encendido. */
const accountSegments: SegmentOption<"PREPAGO" | "POSTPAGO" | null>[] = [
  { value: null, label: "todos", Icon: Layers, tone: "neutral" },
  { value: "POSTPAGO", label: "pospago", Icon: CalendarClock, tone: "teal" },
  { value: "PREPAGO", label: "prepago", Icon: Wallet, tone: "brand" },
];



const countLabel = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export default function TransactionsDashboard() {
  const revision = usePlatformUpdates();
  const [resuming, setResuming] = useState<string | null>(null);
  const [resumeError, setResumeError] = useState("");
  /* Montos realmente recargados en cada plataforma. Arrancan en lo solicitado
     porque es el caso normal, pero el backend acepta que difieran y por eso
     este paso no puede automatizarse. */
  const [effective, setEffective] = useState<Record<string, string>>({});
  const [transactions, setTransactions] = useState<TransactionListItem[]>([]);
  const [selected, setSelected] = useState<AdminTransactionDetail | null>(null);
  const [query, setQuery] = useState(""); const [search, setSearch] = useState(""); const [type, setType] = useState<"PREPAGO" | "POSTPAGO" | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [loading, setLoading] = useState(true); const [detailLoading, setDetailLoading] = useState(false); const [error, setError] = useState("");
  const [pageInfo, setPageInfo] = useState({ totalItems: 0, totalPages: 1, totals: { pautaAmount: 0, totalAmount: 0, payments: 0, unpaid: 0 } });
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  /* La búsqueda va al servidor, así que se espera a que el administrador deje de
     escribir en vez de pedir una consulta por tecla. */
  useEffect(() => { const timer = window.setTimeout(() => setSearch(query.trim()), 300); return () => window.clearTimeout(timer); }, [query]);
  /* Cualquier cambio de filtro devuelve a la primera página: quedarse en la 3 de
     un resultado que ahora tiene una sola muestra una lista vacía. */
  function changeQuery(value: string) { setQuery(value); setPageNumber(1); setPaymentFilter(null); }
  /* «de 3»: las recargas que pagó esa misma transferencia. Es una búsqueda por
     su código, a la vista en el buscador, con una línea para volver a todas. */
  const [paymentFilter, setPaymentFilter] = useState<string | null>(null);
  function showPayment(code: string) { setQuery(code); setSearch(code); setPageNumber(1); setPaymentFilter(code); }
  /* El cubo de los que no tienen gestor. Solo se le ofrece al admin: un
     gestor que lo pidiera no obtendria huerfanos ajenos sino nada, porque
     su recorte y este filtro condicionan el mismo campo. */
  const isAdmin = getCurrentUser()?.role === "ADMIN";
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  /* Facturas que no logran emitirse. Es operación del sistema, no de cartera:
     solo las ve el admin. Si la consulta falla no se muestra nada; el aviso
     no debe tapar la pantalla de transacciones. */
  const [unissued, setUnissued] = useState<{ invoices: UnissuedInvoice[]; checkedAt: Date }>({ invoices: [], checkedAt: new Date(0) });
  const reloadUnissued = useCallback(() => {
    if (!isAdmin) return;
    getUnissuedInvoices().then((invoices) => setUnissued({ invoices, checkedAt: new Date() })).catch(() => undefined);
  }, [isAdmin]);
  useEffect(() => { reloadUnissued(); }, [reloadUnissued, revision]);
  const [dates, setDates] = useState<DayRange>(emptyDayRange);
  function changeDates(value: DayRange) { setDates(value); setPageNumber(1); }
  /* Un solo sitio para los filtros: el refresco tras ejecutar un paso los
     repetía a mano y un filtro nuevo se habría quedado fuera. */
  const listFilters = useMemo((): AdminTransactionFilters => ({ page: pageNumber, limit: PAGE_SIZE, search: search || undefined, accountType: type ?? undefined, owner: unassignedOnly ? "unassigned" : undefined, ...apiDayRange(dates) }), [pageNumber, search, type, unassignedOnly, dates]);

  function changeType(value: "PREPAGO" | "POSTPAGO" | null) { setType(value); setPageNumber(1); }

  useEffect(() => { let active = true; getAdminTransactionsPage(listFilters).then((page) => { if (active) { setError(""); setTransactions(page.items); setPageInfo({ totalItems: page.totalItems, totalPages: page.totalPages, totals: page.totals }); setUpdatedAt(new Date()); } }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "No fue posible consultar las recargas"); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [listFilters, revision]);

  const selectedId = selected?.id;
  useEffect(() => { if (!selectedId) return; let active = true; getAdminTransactionDetail(selectedId).then((next) => { if (active) setSelected(next); }).catch(() => undefined); return () => { active = false; }; }, [selectedId, revision]);
  /* Los tres pasos de ejecución comparten forma: bloquear, llamar, refrescar
     detalle y listado. El saldo de la pauta se mueve en el segundo. */
  async function runExecution(key: string, action: () => Promise<unknown>) {
    if (!selected || resuming) return;
    const transactionId = selected.id;
    setResuming(key); setResumeError("");
    try {
      await action();
      const next = await getAdminTransactionDetail(transactionId);
      setSelected((current) => current?.id === transactionId ? next : current);
      const page = await getAdminTransactionsPage(listFilters);
      setTransactions(page.items);
      setPageInfo({ totalItems: page.totalItems, totalPages: page.totalPages, totals: page.totals });
    } catch (reason) { setResumeError(reason instanceof Error ? reason.message : "No fue posible completar la operación"); }
    finally { setResuming(null); }
  }

  async function resume(detailId: string) {
    if (!selected || resuming) return;
    const transactionId = selected.id;
    setResuming(detailId); setResumeError("");
    try {
      const detail = selected.details.find((item) => item.id === detailId);
      if (detail?.version === undefined) throw new Error("Actualiza el detalle antes de reanudar");
      await resumeTransactionDetail(transactionId, detailId, detail.version);
      const next = await getAdminTransactionDetail(transactionId);
      setSelected((current) => current?.id === transactionId ? next : current);
      setTransactions((current) => current.map((item) => item.id === transactionId ? { ...item, pausedDetails: next.details.filter((detail) => detail.pausedAt).length } : item));
    } catch (reason) { setResumeError(reason instanceof Error ? reason.message : "No fue posible reanudar la recarga"); }
    finally { setResuming(null); }
  }

  const rangeLabel = useMemo(() => {
    if (!pageInfo.totalItems) return "0 resultados";
    const first = (pageNumber - 1) * PAGE_SIZE + 1;
    return `${first}-${Math.min(first + transactions.length - 1, pageInfo.totalItems)} de ${pageInfo.totalItems}`;
  }, [pageInfo.totalItems, pageNumber, transactions.length]);

  async function open(id: string) { setDetailLoading(true); setError(""); setResumeError(""); try { setSelected(await getAdminTransactionDetail(id)); } catch (reason) { setError(reason instanceof Error ? reason.message : "No fue posible cargar el detalle"); } finally { setDetailLoading(false); } }

  return <div className={styles.module}>
    <div className={styles.toolbar}><SearchField value={query} onChange={changeQuery} placeholder="Buscar por cliente o código" placeholderTone="strong" /><div className={styles.filters}><div className={styles.filterGroup}><span>tipo de cuenta</span><SegmentedFilter label="Tipo de cuenta" options={accountSegments} value={type} onChange={changeType} /></div>{isAdmin && <div className={styles.filterGroup}><span>gestor</span><ToggleChip className={styles.managerFilter} pressed={unassignedOnly} onClick={() => setUnassignedOnly((current) => !current)}><UserMinus size={15} aria-hidden="true" />sin asignar</ToggleChip></div>}<DateRangeFilter value={dates} onChange={changeDates} /></div></div>
    <UnissuedInvoices invoices={unissued.invoices} checkedAt={unissued.checkedAt} onChanged={reloadUnissued} />
    <div className={styles.overview}><div><small>recargas</small><strong>{pageInfo.totalItems}</strong><span className={styles.overviewNote}>{countLabel(pageInfo.totals.payments, "pago", "pagos")} · {pageInfo.totals.unpaid} por pagar</span></div><div><small>inversión en pauta</small><strong>{formatAmount(pageInfo.totals.pautaAmount)}</strong></div><div><small>total facturable</small><strong>{formatAmount(pageInfo.totals.totalAmount)}</strong></div></div>
    {paymentFilter && <p className={styles.paymentFilter}>Recargas pagadas con <span>{paymentFilter}</span> · <button type="button" className={styles.paymentFilterClear} onClick={() => changeQuery("")}>ver todas</button></p>}
    <div className={styles.listMeta}><span>{rangeLabel}</span><span>{updatedAt ? `actualizado a las ${formatClock(updatedAt)}` : "consultando…"}</span></div>
    <div className={styles.list} aria-live="polite" aria-busy={loading || detailLoading}>
      {transactions.map((item) => <article key={item.id} className={styles.row}>
        <ListCell className={styles.cell} label="cliente"><TruncatedText className={styles.clientName}>{item.clientName}</TruncatedText></ListCell>
        <DateCell value={item.createdAt} />
        <div className={`${styles.cell} ${styles.codeCell}`} data-account={item.accountTypeSnapshot}><strong>{item.accountTypeSnapshot === "POSTPAGO" ? <CalendarClock size={14} aria-hidden="true" /> : <Wallet size={14} aria-hidden="true" />}código {accountTypeLabel(item.accountTypeSnapshot)}</strong>
          {/* El del pago, que es el que dicta el cliente. Sin pago, «por pagar»: el
              código de una recarga anterior a REC- empieza por TX- y se leía como un pago. */}
          {item.paymentCode ? <CopyCode code={item.paymentCode} tone="strong" size="small" mono /> : <span className={styles.unpaidCode}>por pagar</span>}
          {/* En su propia línea: junto al código le quitaba sitio y el código quedaba en «TX-7…». */}
          {item.paymentCode && (item.paymentRecharges ?? 1) > 1 && paymentFilter !== item.paymentCode && <button type="button" className={styles.paymentScope} title={`Ver las ${item.paymentRecharges} recargas de este pago`} onClick={() => showPayment(item.paymentCode!)}>paga {item.paymentRecharges} recargas</button>}
        </div>
        <ListCell className={styles.cell} label="inversión / total"><span className={styles.amount}>{formatAmount(item.pautaAmount)}</span><span className={styles.totalDue}>a pagar {formatAmount(item.totalAmount)}</span></ListCell>
        <ListCell className={styles.cell} label="recarga / pago"><div className={styles.statuses}><StatusPill tone={rechargeStatusTone(item.rechargeStatus)}>{rechargeStatusLabel(item.rechargeStatus)}</StatusPill>{Boolean(item.pausedDetails) && <StatusPill tone="neutral">{`${item.pausedDetails} en stop`}</StatusPill>}<StatusPill tone={paymentStatusTone(item.paymentStatus)}>{paymentStatusLabel(item.paymentStatus)}</StatusPill></div>
          {item.dueDate && (item.paymentStatus === "IN_CREDIT" || item.paymentStatus === "OVERDUE") && <span className={`${styles.dueDate} ${item.paymentStatus === "OVERDUE" ? styles.dueOverdue : ""}`}>{dueLabel(item.dueDate)}</span>}
        </ListCell>
        <div className={styles.platforms} aria-label="Plataformas">{item.platforms.map((platform) => <PlatformPill key={platform} platform={platform.toLowerCase() as AdvertisingPlatform} size="compact" />)}</div>
        <RowDetailLink className={styles.detailsButton} disabled={detailLoading} onClick={() => void open(item.id)}>ver detalles</RowDetailLink>
      </article>)}
      {loading && <><div className={`${styles.row} ${styles.skeleton}`} aria-hidden="true" /><div className={`${styles.row} ${styles.skeleton}`} aria-hidden="true" /></>}
      {!loading && error && <p className={`${styles.message} ${styles.errorMessage}`} role="alert">{error}</p>}
      {!loading && !error && !transactions.length && <p className={styles.message}>No hay recargas para los filtros seleccionados.</p>}
    </div>

    <Pagination page={pageNumber} totalPages={pageInfo.totalPages} disabled={loading} label="Paginación de recargas" onChange={setPageNumber} />

    {/* El mismo detalle que ve el cliente en «tus facturas». Lo que solo hace
        el equipo -ejecutar la recarga- va dentro de cada tarjeta y en el pie. */}
    <InvoiceDetailModal
      transaction={selected}
      onClose={() => setSelected(null)}
      allowReceiptUpload={false}
      audience="team"
      subtitle={selected?.clientName}
      /* Sin nada que hacer sobre la plataforma devuelve null: un fragmento vacío
         pintaría el separador de la tarjeta sin contenido debajo. */
      detailActions={(detail) => selected && (detail.pausedAt || (selected.rechargeStatus === "PROCESSING" && detail.status !== "COMPLETED")) ? <>
        {detail.pausedAt && <>
          <p className={styles.executionNote}>{detail.pautaStatus !== "ACTIVE" ? "Reactiva la plataforma antes de reanudar." : "Reanudación manual; se validará el pago."}</p>
          <Button variant="elevated" size="cta" type="button" disabled={Boolean(resuming) || detail.pautaStatus !== "ACTIVE"} onClick={() => void resume(detail.id)}>{resuming === detail.id ? "Reanudando…" : "Reanudar recarga"}</Button>
        </>}
        {selected.rechargeStatus === "PROCESSING" && !detail.pausedAt && detail.status !== "COMPLETED" && <div className={styles.executeDetail}>
          <label htmlFor={`effective-${detail.id}`}>monto recargado</label>
          <TextInput size="compact" id={`effective-${detail.id}`} type="number" min="0.01" step="0.01" inputMode="decimal" readOnly={!isAdmin} title={isAdmin ? undefined : "Acreditar un importe distinto al solicitado requiere un administrador"} value={effective[detail.id] ?? String(detail.requestedAmount)} onChange={(event) => setEffective((current) => ({ ...current, [detail.id]: event.target.value }))} />{!isAdmin && <small className={styles.executionNote}>Si lo recargado no coincide con lo solicitado, lo acredita un administrador.</small>}
          <Button size="compact" disabled={Boolean(resuming)} onClick={() => void runExecution(detail.id, () => completeTransactionDetail(selected.id, detail.id, effective[detail.id] ?? String(detail.requestedAmount)))}>{resuming === detail.id ? "Acreditando…" : "marcar como recargada"}</Button>
        </div>}
      </> : null}
      footer={selected && <>
        {(selected.rechargeStatus === "APPROVED" || selected.rechargeStatus === "PROCESSING") && <div className={styles.executeBar}>
          {selected.rechargeStatus === "APPROVED"
            ? <><p>Aprobada: el saldo del cliente no se mueve hasta ejecutar la recarga.</p><Button variant="elevated" size="cta" type="button" disabled={Boolean(resuming)} onClick={() => void runExecution("start", () => startTransactionRecharge(selected.id))}>{resuming === "start" ? "Iniciando…" : "Iniciar recarga"}</Button></>
            : selected.details.every((detail) => detail.status === "COMPLETED")
              ? <><p>Todas las plataformas acreditadas. Al completar se emite la factura.</p><Button variant="elevated" size="cta" type="button" disabled={Boolean(resuming)} onClick={() => void runExecution("complete", () => completeTransaction(selected.id))}>{resuming === "complete" ? "Completando…" : "Completar recarga"}</Button></>
              : <p>En proceso: registra en cada plataforma el monto recargado.</p>}
        </div>}
        {resumeError && <p className={`${styles.message} ${styles.errorMessage}`} role="alert">{resumeError}</p>}
        {selected.invoice && <TransactionInvoiceIssue key={selected.invoice.id} invoices={unissued.invoices} invoiceId={selected.invoice.id} checkedAt={unissued.checkedAt} onChanged={reloadUnissued} />}
        <p className={styles.auditFooter}><span>Factura: {selected.invoice ? `${selected.invoice.invoiceNumber} · ${invoiceStatusLabel(selected.invoice.status)}${selected.invoice.fiscalNumber ? ` · ${selected.invoice.fiscalNumber}` : ""}` : "se emitirá al completar"}</span><span>{selected.verifications.length} {selected.verifications.length === 1 ? "verificación registrada" : "verificaciones registradas"}</span></p>
      </>}
    />
  </div>;
}
