"use client";

import { useCallback, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { AdvertisingPlatform } from "../../design-system/types";
import { resolveApiAssetUrl, type PaymentGroup, type TransactionListItem } from "../../lib/recharges-api";
import { fetchAuthenticatedFile } from "../../lib/auth-api";
import { formatAmount, formatDateTime, formatDay, shortFileName, shortInvoiceNumber } from "../../lib/format";
import { paymentStatusLabel, rechargeStatusLabel } from "../../lib/status-labels";
import { paymentStatusTone, rechargeStatusTone } from "../../lib/status-tone";
import ModalShell from "../../components/organisms/modal-shell";
import FileViewer, { type ViewerFile } from "../../components/organisms/file-viewer";
import PlatformPill from "../../components/atoms/platform-pill";
import StatusPill from "../../components/atoms/status-pill";
import CopyCode from "../../components/molecules/copy-code";
import DocumentRing from "../../components/molecules/document-ring";
import InvoicePicker from "./invoice-picker";
import styles from "./payment-detail-modal.module.css";

type PaymentDetailModalProps = {
  payment: PaymentGroup | null;
  onClose: () => void;
  /* Abre el detalle de siempre de una recarga (avance, desglose, factura). */
  onOpenRecharge: (rechargeId: string) => void;
};

/* El detalle de una transferencia que paga varias recargas: arriba lo que es
   de la transferencia entera; debajo un bloque por sucursal con su subtotal,
   porque lo primero que pregunta una empresa es cuánto es de cada una, y la
   factura va por recarga. */
export default function PaymentDetailModal({ payment, onClose, onOpenRecharge }: PaymentDetailModalProps) {
  const [viewing, setViewing] = useState<ViewerFile | null>(null);
  const [choosingInvoice, setChoosingInvoice] = useState(false);
  const branches = payment ? byBranch(payment.recharges) : [];

  const issued = payment?.invoices ?? [];
  const documents = useRef<HTMLDivElement>(null);
  const closePicker = useCallback(() => setChoosingInvoice(false), []);
  const openInvoice = (invoice: PaymentGroup["invoices"][number]) => { setChoosingInvoice(false); setViewing({ url: resolveApiAssetUrl(invoice.documentUrl), name: `factura ${invoice.invoiceNumber}` }); };
  function close() { setChoosingInvoice(false); onClose(); }

  return <ModalShell open={Boolean(payment)} labelledBy="payment-detail-title" className={styles.modal} onClose={close}>
    {payment && <>
      <h2 id="payment-detail-title">Detalle del pago</h2>
      <dl className={styles.data}>
        <div><dt>Código</dt><dd>{payment.paymentCode ? <CopyCode code={payment.paymentCode} contained /> : "—"}</dd></div>
        <div><dt>Fecha</dt><dd>{formatDateTime(payment.date)}</dd></div>
        <div><dt>Estado de pago</dt><dd><StatusPill tone={paymentStatusTone(payment.paymentStatus)}>{paymentStatusLabel(payment.paymentStatus)}</StatusPill></dd></div>
        <div><dt>Total</dt><dd className={styles.total}>{formatAmount(payment.totalAmount)}</dd></div>
      </dl>
      {/* Los mismos círculos que el detalle de una recarga. La transferencia es
          una; las facturas son una por recarga, así que el círculo dice cuántas
          hay y, si son varias, deja elegir cuál abrir. */}
      <div ref={documents} className={styles.documents} aria-label="Documentos del pago">
        <DocumentRing label="facturas"
          {...(issued.length === 0
            ? { caption: payment.recharges.length > 1 ? "Llegan al acreditar tus recargas" : "Llega al acreditar tu recarga" }
            : issued.length === 1
              ? { caption: issued.length < payment.recharges.length ? `1 de ${payment.recharges.length} emitidas` : shortInvoiceNumber(issued[0]!.invoiceNumber), captionTitle: issued[0]!.invoiceNumber, onClick: () => openInvoice(issued[0]!) }
              : { caption: issued.length < payment.recharges.length ? `${issued.length} de ${payment.recharges.length} emitidas` : `Las ${issued.length} emitidas`, expanded: choosingInvoice, onClick: () => setChoosingInvoice((value) => !value) })} />
        <DocumentRing label="transf."
          {...(payment.receipt
            ? { caption: shortFileName(payment.receipt.originalName), captionTitle: payment.receipt.originalName, onClick: () => setViewing({ url: resolveApiAssetUrl(`/files/receipts/${encodeURIComponent(payment.receipt!.id)}/content`), name: payment.receipt!.originalName }) }
            : { caption: "Sin comprobante" })} />
        <InvoicePicker open={choosingInvoice && issued.length > 1} invoices={issued} recharges={payment.recharges} anchor={documents} onPick={openInvoice} onClose={closePicker} />
      </div>

      <p className={styles.count}>{payment.recharges.length === 1 ? "1 recarga" : `${payment.recharges.length} recargas`}{branches.length > 1 ? ` · ${branches.length} sucursales` : ""}</p>
      {branches.map((branch) => <section key={branch.clientId} className={styles.branch} aria-labelledby={`branch-${branch.clientId}`}>
        <header>
          <h3 id={`branch-${branch.clientId}`}>{branch.name}</h3>
          <span>{branch.recharges.length === 1 ? "1 recarga" : `${branch.recharges.length} recargas`} · <strong>{formatAmount(branch.total)}</strong></span>
        </header>
        <ul>
          {/* Cada fila abre su recarga. Solo se dice lo que cambia de una a
              otra: la fecha, si no es la del pago, y el estado, si no está
              completada. Las facturas están en el círculo de arriba. */}
          {branch.recharges.map((item) => {
            const day = formatDay(item.createdAt);
            const completed = item.rechargeStatus === "COMPLETED";
            return <li key={item.id}>
              <button type="button" className={styles.recharge} aria-haspopup="dialog" aria-label={`Ver recarga de ${item.platforms.map((value) => value.toLowerCase()).join(", ")}, ${formatAmount(item.totalAmount)}`} onClick={() => { setChoosingInvoice(false); onOpenRecharge(item.id); }}>
                <span className={styles.what}>
                  {item.platforms.map((value) => <PlatformPill key={value} platform={value.toLowerCase() as AdvertisingPlatform} size="compact" />)}
                  {(day !== formatDay(payment.date) || !completed) && <span className={styles.meta}>
                    {day !== formatDay(payment.date) && <span>{day}</span>}
                    {!completed && <StatusPill tone={rechargeStatusTone(item.rechargeStatus)}>{rechargeStatusLabel(item.rechargeStatus)}</StatusPill>}
                  </span>}
                </span>
                <span className={styles.amount}>{formatAmount(item.totalAmount)}</span>
                <ChevronRight className={styles.chevron} size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </li>;
          })}
        </ul>
      </section>)}
      <FileViewer file={viewing} loadFile={fetchAuthenticatedFile} onClose={() => setViewing(null)} />
    </>}
  </ModalShell>;
}

function byBranch(recharges: readonly TransactionListItem[]) {
  const branches = new Map<string, { clientId: string; name: string; total: number; recharges: TransactionListItem[] }>();
  for (const item of recharges) {
    const branch = branches.get(item.clientId) ?? { clientId: item.clientId, name: item.clientName, total: 0, recharges: [] };
    branch.recharges.push(item);
    // Suma en centavos para no arrastrar decimales de coma flotante.
    branch.total = Math.round(branch.total * 100 + item.totalAmount * 100) / 100;
    branches.set(item.clientId, branch);
  }
  return [...branches.values()];
}
