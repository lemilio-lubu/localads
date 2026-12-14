"use client";

import Image from "next/image";
import { ReactNode, useRef, useState } from "react";
import type { AdvertisingPlatform } from "../../design-system/types";
import { latestReceiptOf, resolveApiAssetUrl, uploadPaymentReceipt, type ClientTransactionDetail, type TransactionDetail } from "../../lib/recharges-api";
import { fetchAuthenticatedFile } from "../../lib/auth-api";
import { formatAmountOr, formatDateTimeOr, shortFileName, shortInvoiceNumber } from "../../lib/format";
import { paymentStatusLabel, rechargeStatusLabel, transactionDetailStatusLabel, verificationStatusLabel } from "../../lib/status-labels";
import ModalShell from "../../components/organisms/modal-shell";
import Disclosure from "../../components/molecules/disclosure";
import PaymentAccountPanel from "./payment-account-panel";
import PlatformPill from "../../components/atoms/platform-pill";
import StatusPill from "../../components/atoms/status-pill";
import CopyCode from "../../components/molecules/copy-code";
import DocumentRing from "../../components/molecules/document-ring";
import styles from "./invoice-detail-modal.module.css";
import FileViewer, { type ViewerFile } from "../../components/organisms/file-viewer";
import { paymentStatusTone, rechargeStatusTone, verificationStatusTone } from "../../lib/status-tone";
import { paymentVerificationMessage, pendingInvoiceLabel, platformList, rechargeMessage, rechargeSteps } from "../../lib/transaction-progress";
import Button from "../../components/atoms/button";
import { platformLogo } from "../../lib/platform-logos";

const icons: Record<AdvertisingPlatform, string> = { meta: platformLogo("meta"), google: platformLogo("google"), tiktok: platformLogo("tiktok") };

function DetailCard({ detail, actions }: { detail: TransactionDetail; actions?: ReactNode }) {
  const platform = detail.platform.toLowerCase() as AdvertisingPlatform;
  return <article className={`${styles.platformCard} ${styles[platform]}`}>
    <header><span className={styles.platformIcon}><Image src={icons[platform]} alt="" fill sizes="32px" /></span><PlatformPill platform={platform} /><StatusPill tone={detail.pausedAt ? "neutral" : rechargeStatusTone(detail.status)}>{detail.pausedAt ? "stop · pausada" : transactionDetailStatusLabel(detail.status)}</StatusPill></header>
    <dl>
      <div><dt>monto de pauta</dt><dd>{formatAmountOr(detail.requestedAmount)}</dd></div><div><dt>ISD (5%)</dt><dd>{formatAmountOr(detail.isdAmount)}</dd></div>
      <div><dt>comisión agencia (10%)</dt><dd>{formatAmountOr(detail.agencyFeeAmount)}</dd></div><div><dt>IVA (15%)</dt><dd>{formatAmountOr(detail.vatAmount)}</dd></div>
      <div><dt>total del detalle</dt><dd>{formatAmountOr(detail.totalAmount)}</dd></div><div className={styles.rechargeDate}><dt>fecha efectiva</dt><dd>{formatDateTimeOr(detail.effectiveRechargeDate)}</dd></div>
    </dl>
    {actions && <div className={styles.cardActions}>{actions}</div>}
  </article>;
}

/* El mismo detalle lo ven el cliente y el portal interno. Lo que solo hace el
   equipo -ejecutar la recarga plataforma por plataforma, completarla- entra
   por los huecos: `detailActions` dentro de cada tarjeta y `footer` debajo.
   El cliente no pasa ninguno y lo ve como siempre. */
type Props = {
  transaction: ClientTransactionDetail | null;
  onClose: () => void;
  /* El cliente sube aquí su comprobante; el equipo solo lo consulta. */
  /* Recibe el código del pago nuevo para enseñárselo al cliente. */
  onReceiptUploaded?: (paymentCode: string) => void;
  allowReceiptUpload?: boolean;
  subtitle?: string;
  detailActions?: (detail: TransactionDetail) => ReactNode;
  footer?: ReactNode;
  /* El cliente lee en qué punto está su recarga y qué falta; el equipo ya lo
     sabe por los estados y no recibe textos en segunda persona. */
  audience?: "client" | "team";
};

export default function InvoiceDetailModal({ transaction, onClose, onReceiptUploaded, allowReceiptUpload = true, subtitle, detailActions, footer, audience = "client" }: Props) {
  const receiptInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  /* Factura y comprobante se ven aquí mismo, en un visor encima del detalle. */
  const [viewing, setViewing] = useState<ViewerFile | null>(null);

  // El pago admite comprobante mientras no este confirmado. Un pago rechazado
  // tambien lo admite: el cliente puede regularizar con una nueva evidencia.
  const payment = transaction?.payment ?? null;
  const acceptsReceipt = allowReceiptUpload && Boolean(payment) && ["IN_CREDIT", "OVERDUE", "REJECTED", "PENDING"].includes(payment!.status);
  const showPaymentData = acceptsReceipt;
  /* Siempre el de la propia recarga: con multicuenta, la sesión puede ser de
     prepago y la recarga de una sucursal de pospago. */
  const postpaid = transaction?.accountTypeSnapshot === "POSTPAGO";

  async function sendReceipt(file: File | null | undefined) {
    if (!file || !payment) return;
    setUploading(true); setUploadError("");
    try {
      const uploaded = await uploadPaymentReceipt(payment.id, file);
      onReceiptUploaded?.(uploaded.code);
    } catch (reason: unknown) {
      setUploadError(reason instanceof Error ? reason.message : "No fue posible cargar el comprobante");
    } finally {
      setUploading(false);
      if (receiptInput.current) receiptInput.current.value = "";
    }
  }

  const receipt = transaction ? latestReceiptOf(transaction) : null;
  const forClient = audience === "client";
  const paymentCode = receipt?.code ?? null;
  const steps = transaction && forClient ? rechargeSteps(postpaid, transaction.rechargeStatus) : null;
  const progressMessage = transaction && forClient ? rechargeMessage(transaction.rechargeStatus, platformList(transaction.details.map((detail) => detail.platform)), Boolean(transaction.invoice?.documentUrl)) : "";
  return <ModalShell open={Boolean(transaction)} labelledBy="invoice-detail-title" className={`${styles.modal} ${footer ? styles.withFooter : ""} ${showPaymentData ? styles.withPayment : ""}`} onClose={onClose}>
    {transaction && <>
      <div className={styles.summary}>
        <h2 id="invoice-detail-title">Detalle de transacción</h2>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        <div className={styles.accountLabel}><Image src="/figma/pay.svg" alt="" width={24} height={24} /><strong>{postpaid ? "pospago" : "prepago"}</strong></div>
        <dl className={styles.transactionData}>
          {/* El código del pago es el que ve el cliente; el equipo ve además el de la recarga. */}
          <div><dt>Código</dt><dd>{paymentCode ? <CopyCode code={paymentCode} contained /> : "por pagar"}{!forClient && <small className={styles.rechargeCode} title={transaction.code}>recarga {transaction.code}</small>}</dd></div><div><dt>Fecha</dt><dd>{formatDateTimeOr(transaction.createdAt)}</dd></div>
          <div><dt>Estado de recarga</dt><dd><StatusPill tone={rechargeStatusTone(transaction.rechargeStatus)}>{rechargeStatusLabel(transaction.rechargeStatus)}</StatusPill></dd></div><div><dt>Estado de pago</dt><dd><StatusPill tone={paymentStatusTone(transaction.payment?.status)}>{paymentStatusLabel(transaction.payment?.status)}</StatusPill></dd></div>
          <div><dt>Inversión</dt><dd>{formatAmountOr(transaction.pautaAmount)}</dd></div><div><dt>Total</dt><dd>{formatAmountOr(transaction.totalAmount)}</dd></div>
          {transaction.payment?.dueDate && <div><dt>Vencimiento</dt><dd>{formatDateTimeOr(transaction.payment.dueDate)}</dd></div>}
        </dl>
        {forClient && progressMessage && <section className={styles.progress} aria-labelledby="recharge-progress-title">
          <strong id="recharge-progress-title">Avance de la recarga</strong>
          {steps && <ol>{steps.map((step, index) => <li key={step.label} data-reached={step.reached} aria-current={step.reached && !steps[index + 1]?.reached ? "step" : undefined}>{step.label}</li>)}</ol>}
          <p>{progressMessage}</p>
        </section>}
        {transaction.verification && <section className={styles.verificationSummary} aria-labelledby="verification-summary-title">
          <div><strong id="verification-summary-title">{forClient ? "Verificación de tu pago" : "Estado de verificación"}</strong><StatusPill tone={verificationStatusTone(transaction.verification.status)}>{verificationStatusLabel(transaction.verification.status)}</StatusPill></div>
          {forClient && paymentVerificationMessage(transaction.verification.status, postpaid) && <p>{paymentVerificationMessage(transaction.verification.status, postpaid)}</p>}
          {transaction.verification.reviewReason && <p><span>Motivo de revisión</span>{transaction.verification.reviewReason}</p>}
          <small>Actualizado {formatDateTimeOr(transaction.verification.updatedAt)}</small>
        </section>}
        <div className={styles.traceability}><strong>Resumen financiero</strong><ol><li>ISD: {formatAmountOr(transaction.isdAmount)}</li><li>Comisión: {formatAmountOr(transaction.agencyFeeAmount)}</li><li>IVA: {formatAmountOr(transaction.vatAmount)}</li></ol></div>
      </div>
      <div className={styles.documentActions} aria-label="Documentos de la transacción">
        <DocumentRing label="factura"
          {...(transaction.invoice?.documentUrl
            ? { caption: shortInvoiceNumber(transaction.invoice.invoiceNumber), captionTitle: transaction.invoice.invoiceNumber, onClick: () => setViewing({ url: resolveApiAssetUrl(transaction.invoice!.documentUrl!), name: `factura ${transaction.invoice!.invoiceNumber}` }) }
            : { caption: forClient ? pendingInvoiceLabel(transaction.rechargeStatus, Boolean(transaction.invoice), transaction.invoice?.status, transaction.invoice?.fiscalNumber) : transaction.invoice?.status === "MANUAL" ? (transaction.invoice.fiscalNumber ? `Facturada a mano · ${transaction.invoice.fiscalNumber}` : "Facturada a mano por AND") : transaction.invoice ? "Pendiente de autorización" : "Se emite al completar" })} />
        <DocumentRing label="transf."
          {...(receipt
            ? { caption: shortFileName(receipt.originalName), captionTitle: receipt.originalName, onClick: () => setViewing({ url: resolveApiAssetUrl(`/files/receipts/${encodeURIComponent(receipt.id)}/content`), name: receipt.originalName }) }
            : { caption: "Sin comprobante" })} />
        {acceptsReceipt && <div className={styles.uploadReceipt}>
          <input ref={receiptInput} type="file" accept="image/png,image/jpeg,application/pdf" hidden onChange={(event) => void sendReceipt(event.target.files?.[0])} />
          <Button size="compact" disabled={uploading} onClick={() => receiptInput.current?.click()}>{uploading ? "Cargando…" : receipt ? "Reemplazar transferencia" : "Subir transferencia"}</Button>
          <small>JPG, PNG o PDF · hasta 5 MB</small>
          {uploadError && <small role="alert" className={styles.uploadError}>{uploadError}</small>}
        </div>}
      </div>
      {showPaymentData && payment && <Disclosure defaultOpen className={styles.payDetails} summaryClassName={styles.paySummary} summary="datos para pagar">
        <PaymentAccountPanel amount={payment.expectedAmount} clientId={transaction?.clientId} />
      </Disclosure>}
      <div className={styles.platformGrid}>{transaction.details.map((detail) => <DetailCard key={detail.id} detail={detail} actions={detailActions?.(detail)} />)}</div>
      {footer && <div className={styles.footer}>{footer}</div>}
      <FileViewer file={viewing} loadFile={fetchAuthenticatedFile} onClose={() => setViewing(null)} />
    </>}
  </ModalShell>;
}
