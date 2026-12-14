"use client";

import { useCallback, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { AdvertisingPlatform } from "../../design-system/types";
import { downloadPaymentDocuments, resolveApiAssetUrl, type PaymentGroup, type PaymentGroupInvoice, type TransactionListItem } from "../../lib/recharges-api";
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
import BillingTag from "../../components/atoms/billing-tag";
import InvoicePicker from "./invoice-picker";
import styles from "./payment-detail-modal.module.css";

type PaymentDetailModalProps = {
  payment: PaymentGroup | null;
  onClose: () => void;
  onOpenRecharge: (rechargeId: string) => void;
  clientId?: string;
};

export default function PaymentDetailModal({ payment, onClose, onOpenRecharge, clientId }: PaymentDetailModalProps) {
  const [viewing, setViewing] = useState<ViewerFile | null>(null);
  const [choosingInvoice, setChoosingInvoice] = useState(false);
  const branches = payment ? byBranch(payment.recharges) : [];

  const issued = payment?.invoices ?? [];
  const invoiceOf = new Map(issued.map((invoice) => [invoice.transactionId, invoice]));
  const opensDirectly = issued.length === 1 && (payment?.recharges.length ?? 0) === 1;
  const download = payment?.receipt && payment.paymentCode ? () => downloadPaymentDocuments(payment.receipt!.id, payment.paymentCode!, clientId) : undefined;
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
      <div ref={documents} className={styles.documents} aria-label="Documentos del pago">
        <DocumentRing label="facturas"
          {...(issued.length === 0
            ? { caption: payment.recharges.length > 1 ? "Llegan al acreditar tus recargas" : "Llega al acreditar tu recarga" }
            : opensDirectly
              ? { caption: shortInvoiceNumber(issued[0]!.invoiceNumber), captionTitle: issued[0]!.invoiceNumber, onClick: () => openInvoice(issued[0]!) }
              : { caption: issued.length < payment.recharges.length ? `${issued.length} de ${payment.recharges.length} emitidas` : `Las ${issued.length} emitidas`, expanded: choosingInvoice, onClick: () => setChoosingInvoice((value) => !value) })} />
        <DocumentRing label="transf."
          {...(payment.receipt
            ? { caption: shortFileName(payment.receipt.originalName), captionTitle: payment.receipt.originalName, onClick: () => setViewing({ url: resolveApiAssetUrl(`/files/receipts/${encodeURIComponent(payment.receipt!.id)}/content`), name: payment.receipt!.originalName }) }
            : { caption: "Sin comprobante" })} />
        <InvoicePicker open={choosingInvoice && issued.length > 0 && !opensDirectly} invoices={issued} recharges={payment.recharges} anchor={documents} onPick={openInvoice} onClose={closePicker} onDownload={download} />
      </div>

      <p className={styles.count}>{[
        payment.recharges.length === 1 ? "1 recarga" : `${payment.recharges.length} recargas`,
        branches.length > 1 ? `${branches.length} sucursales` : "",
        issued.length ? (issued.length === 1 ? "1 factura" : `${issued.length} facturas`) : "",
      ].filter(Boolean).join(" · ")}</p>
      {branches.map((branch) => <section key={branch.clientId} className={styles.branch} aria-labelledby={`branch-${branch.clientId}`}>
        <header>
          <h3 id={`branch-${branch.clientId}`}>{branch.name}</h3>
          <span>{branch.recharges.length === 1 ? "1 recarga" : `${branch.recharges.length} recargas`} · <strong>{formatAmount(branch.total)}</strong></span>
        </header>
        <ul>
          {branch.recharges.map((item) => {
            const day = formatDay(item.createdAt);
            const completed = item.rechargeStatus === "COMPLETED";
            const invoice = invoiceOf.get(item.id);
            return <li key={item.id}>
              <button type="button" className={styles.recharge} aria-haspopup="dialog" aria-label={`Ver recarga de ${item.platforms.map((value) => value.toLowerCase()).join(", ")}, ${formatAmount(item.totalAmount)}, ${invoiceSummary(invoice)}`} onClick={() => { setChoosingInvoice(false); onOpenRecharge(item.id); }}>
                <span className={styles.body}>
                  <span className={styles.what}>
                    {item.platforms.map((value) => <PlatformPill key={value} platform={value.toLowerCase() as AdvertisingPlatform} size="compact" />)}
                    {(day !== formatDay(payment.date) || !completed) && <span className={styles.meta}>
                      {day !== formatDay(payment.date) && <span>{day}</span>}
                      {!completed && <StatusPill tone={rechargeStatusTone(item.rechargeStatus)}>{rechargeStatusLabel(item.rechargeStatus)}</StatusPill>}
                    </span>}
                  </span>
                  <InvoiceLine invoice={invoice} />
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

function invoiceNumberOf(invoice: PaymentGroupInvoice): string {
  return invoice.fiscalNumber ?? shortInvoiceNumber(invoice.invoiceNumber);
}

function invoiceSummary(invoice: PaymentGroupInvoice | undefined): string {
  if (!invoice) return "sin factura todavía";
  const name = invoice.billedToName ? ` a nombre de ${invoice.billedToName}` : "";
  return `factura ${invoiceNumberOf(invoice)}${name}${invoice.otherData ? ", otros datos" : ""}`;
}

function InvoiceLine({ invoice }: { invoice: PaymentGroupInvoice | undefined }) {
  if (!invoice) return <span className={styles.invoice}>sin factura todavía · llega al acreditarse</span>;
  return <span className={styles.invoice}>
    <span>factura <span className={styles.invoiceNumber} title={invoice.invoiceNumber}>{invoiceNumberOf(invoice)}</span>{invoice.billedToName && ` · ${invoice.billedToName}`}</span>
    {invoice.otherData && <BillingTag kind="other" />}
  </span>;
}

function byBranch(recharges: readonly TransactionListItem[]) {
  const branches = new Map<string, { clientId: string; name: string; total: number; recharges: TransactionListItem[] }>();
  for (const item of recharges) {
    const branch = branches.get(item.clientId) ?? { clientId: item.clientId, name: item.clientName, total: 0, recharges: [] };
    branch.recharges.push(item);
    branch.total = Math.round(branch.total * 100 + item.totalAmount * 100) / 100;
    branches.set(item.clientId, branch);
  }
  return [...branches.values()];
}
