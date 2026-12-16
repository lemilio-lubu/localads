"use client";

import Image from "next/image";
import { Check, Download, ExternalLink, RotateCw, ShieldAlert, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import StatusPill from "../../components/atoms/status-pill";
import ModalShell from "../../components/organisms/modal-shell";
import { authenticatedFetch, openAuthenticatedFile } from "../../lib/auth-api";
import { coveredBranches, coveredLabel, downloadTeamPaymentDocuments, type AdminVerification, type PendingVerification, type VerificationStatus } from "../../lib/admin-recharges-api";
import { pendingDownloadLabel, usePendingDownload } from "../payments/use-pending-download";
import { formatAmount, formatCalendarDay, formatDateTime, formatDay } from "../../lib/format";
import { paymentDestinationLabel } from "../payments/payment-account-panel";
import { usePaymentAccount } from "../../lib/use-payment-account";
import { resolveApiAssetUrl } from "../../lib/recharges-api";
import { verificationIssueLabel, verificationStatusLabel } from "../../lib/status-labels";
import { verificationStatusTone } from "../../lib/status-tone";
import styles from "./verification-review-modal.module.css";
import { TextArea } from "../../components/atoms/text-field";
import Button from "../../components/atoms/button";
import TextButton from "../../components/atoms/text-button";
import CopyCode from "../../components/molecules/copy-code";

export type VerificationSelection = { item: PendingVerification; detail: AdminVerification };

const reviewStatuses: VerificationStatus[] = ["EN_REVISION", "VERIFICADA_AUTOMATICAMENTE"];

type Props = {
  selected: VerificationSelection | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  /* Las notas solo se piden cuando a una transferencia de varias recargas le
     falta dinero. Devuelve si se aprobó, como onReject. */
  onApprove: (notes: string) => Promise<boolean>;
  /* Devuelve el pago al cliente para que suba otro comprobante. Devuelve si se
     envió: solo entonces se cierra el formulario del motivo. */
  onReject: (reason: string) => Promise<boolean>;
  onRetryOcr: () => void;
};

/* La revisión de una transferencia: comprobante a la izquierda, datos a validar
   y la decisión a la derecha. Las decisiones las ejecuta la pantalla, que es
   quien refresca la lista. */
export default function VerificationReviewModal({ selected, ...props }: Props) {
  /* Fuera del contenido para que la cuenta de cobro se pida al cargar la
     pantalla y no al abrir cada revisión. */
  const [paymentAccount] = usePaymentAccount();
  const destination = paymentAccount.status === "ready" ? paymentDestinationLabel(paymentAccount.data.account) ?? "No configurada" : "—";
  return <ModalShell open={Boolean(selected)} labelledBy="verification-title" onClose={props.onClose} className={styles.modal}>{selected && <ReviewContent selected={selected} destination={destination} {...props} />}</ModalShell>;
}

/* Se monta al abrir y se desmonta al cerrar: comprobante y motivo empiezan de
   cero en cada revisión. */
function ReviewContent({ selected, destination, busy, error, onApprove, onReject, onRetryOcr }: Omit<Props, "selected" | "onClose"> & { selected: VerificationSelection; destination: string }) {
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState("");
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [approving, setApproving] = useState(false);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    authenticatedFetch(resolveApiAssetUrl(selected.item.receiptContentUrl)).then(async (response) => {
      if (!response.ok) throw new Error("No fue posible cargar el comprobante");
      const blob = await response.blob();
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setPreviewUrl(objectUrl);
    }).catch((cause: unknown) => {
      if (active) setPreviewError(cause instanceof Error ? cause.message : "No fue posible mostrar el comprobante");
    }).finally(() => { if (active) setPreviewLoading(false); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [selected]);

  /* Solo un fallo de lectura sin ninguna decisión firmada se puede repetir:
     el backend lo vuelve a comprobar, esto solo decide si ofrecer el botón. */
  const canRetryOcr = selected.detail.status === "EN_REVISION" && selected.detail.receipt.status === "FAILED" && selected.detail.decisionAudit === null;
  const hardBlocked = selected.detail.issues.some((issue) => ["COMPROBANTE_DUPLICADO", "REFERENCIA_BANCARIA_DUPLICADA"].includes(issue));

  function closeReject() { setRejecting(false); setReason(""); }
  function closeApprove() { setApproving(false); setNotes(""); }

  /* Diferencia en centavos entre lo leído y lo esperado. Negativa: falta. */
  const payments = selected.item.payments;
  const difference = selected.detail.detectedAmount == null ? null : Math.round(selected.detail.detectedAmount * 100) - Math.round(selected.detail.expectedAmount * 100);
  /* La misma regla que aplica el servidor (ReceiptAllocationPolicy). */
  const needsShortfallNote = payments.length > 1 && difference !== null && difference < 0;

  async function approve() {
    if (needsShortfallNote && !approving) { setApproving(true); return; }
    if (await onApprove(notes)) closeApprove();
  }

  async function sendReject() {
    if (await onReject(reason)) closeReject();
  }

  return <>
    <header className={styles.modalHeader}><div><small>verificación de transferencia</small><h2 id="verification-title">{selected.item.clientName}</h2><p>{coveredLabel(payments)}</p></div><StatusPill tone={verificationStatusTone(selected.detail.status)}>{verificationStatusLabel(selected.detail.status)}</StatusPill></header>
    <div className={styles.reviewGrid}>
      <section className={styles.previewPanel}>
        <div className={styles.previewHeader}><div><small>evidencia original</small><strong>{selected.detail.receipt.originalName}</strong></div><TextButton underline="hover" onClick={() => void openAuthenticatedFile(resolveApiAssetUrl(selected.item.receiptContentUrl))}>Abrir <ExternalLink size={15} /></TextButton></div>
        <div className={styles.preview}>
          {previewLoading && <span>Cargando comprobante…</span>}
          {previewError && <span className={styles.previewFailure}><ShieldAlert size={24} />{previewError}</span>}
          {previewUrl && selected.detail.receipt.mimeType === "application/pdf" && <iframe src={previewUrl} title="Comprobante de transferencia" />}
          {previewUrl && selected.detail.receipt.mimeType !== "application/pdf" && <Image src={previewUrl} alt={`Comprobante de ${selected.item.clientName}`} fill unoptimized sizes="(max-width: 1120px) 100vw, 580px" />}
        </div>
      </section>
      <section className={styles.dataPanel}>
        <h3>Datos para validar</h3>
        {/* Como un recibo: qué cubre la transferencia y cuánto trae. Con una
            sola recarga se queda como siempre, con sus dos filas. */}
        {payments.length > 1 && <div className={styles.reconciliation} aria-label="Conciliación de la transferencia">
          <ul>{payments.map((payment) => <li key={payment.paymentId}>
            <span><strong className={styles.paymentCode}>{coveredBranches(payments) > 1 ? payment.clientName : "Recarga"}</strong>{payment.dueDate && <small>vence {formatDay(payment.dueDate)}</small>}</span>
            <span>{formatAmount(payment.expectedAmount)}</span>
          </li>)}</ul>
          <dl>
            <div><dt>Esperado</dt><dd>{formatAmount(selected.detail.expectedAmount)}</dd></div>
            <div><dt>Leído</dt><dd>{selected.detail.detectedAmount == null ? "No detectado" : formatAmount(selected.detail.detectedAmount)}</dd></div>
            {difference !== null && <div className={styles.difference}><dt>Diferencia</dt><dd data-match={difference === 0}>{difference === 0 ? "Cuadra" : difference < 0 ? `Faltan ${formatAmount(-difference / 100)}` : `Sobran ${formatAmount(difference / 100)}`}</dd></div>}
          </dl>
        </div>}
        <dl>
          {payments.length === 1 && <>
            <div><dt>Valor esperado</dt><dd>{formatAmount(selected.detail.expectedAmount)}</dd></div>
            <div><dt>Valor detectado</dt><dd data-match={selected.detail.amountMatches}>{selected.detail.detectedAmount == null ? "No detectado" : formatAmount(selected.detail.detectedAmount)}</dd></div>
          </>}
          <div><dt>Código del pago</dt><dd><CopyCode code={selected.detail.code} contained /></dd></div>
          <div><dt>Banco</dt><dd>{selected.detail.ocr?.bank ?? "No identificado"}</dd></div>
          <div><dt>Cuenta de cobro</dt><dd>{destination}</dd></div>
          <div><dt>N.º del banco</dt><dd>{selected.detail.ocr?.transactionCode ?? "No identificado"}</dd></div>
          <div><dt>Fecha detectada</dt><dd>{selected.detail.ocr?.detectedDate ? formatCalendarDay(selected.detail.ocr.detectedDate) : "No detectada"}</dd></div>
          <div><dt>Confianza OCR</dt><dd>{selected.detail.ocr?.confidence == null ? "—" : `${Math.round(selected.detail.ocr.confidence)}%`}</dd></div>
        </dl>
        {invoicedStatuses.includes(selected.detail.status) && <PaymentDocumentsDownload receiptId={selected.detail.receipt.id} paymentCode={selected.detail.code} />}
        {selected.detail.decisionAudit && <div className={styles.audit}>
          <small>decisión registrada</small>
          <strong>{selected.detail.decisionAudit.decision === "APPROVE" ? "Aprobada" : selected.detail.decisionAudit.decision === "REVIEW" ? "En revisión" : "Rechazada"} por {selected.detail.decisionAudit.administratorUserId}</strong>
          <span>{formatDateTime(selected.detail.decisionAudit.createdAt)}</span>
          {(selected.detail.decisionAudit.notes || selected.detail.decisionAudit.reviewReason || selected.detail.decisionAudit.rejectionReason) && <p>{selected.detail.decisionAudit.notes ?? selected.detail.decisionAudit.reviewReason ?? selected.detail.decisionAudit.rejectionReason}</p>}
        </div>}
        {selected.detail.reviewReason && <div className={styles.reviewNotice}>
          <small>Motivo de revisión</small>
          <p>{selected.detail.reviewReason}</p>
          <span>Actualizado {formatDateTime(selected.detail.updatedAt ?? selected.detail.decisionAudit?.createdAt ?? selected.detail.createdAt)}</span>
        </div>}
        {selected.detail.issues.length > 0 && <div className={styles.issues}><strong>Señales de revisión</strong><ul>{selected.detail.issues.map((issue) => <li key={issue}>{verificationIssueLabel(issue)}</li>)}</ul></div>}
        {canRetryOcr && <div className={styles.actions}><Button disabled={busy} onClick={onRetryOcr}><RotateCw size={17} />{busy ? "Leyendo…" : "Reintentar lectura"}</Button></div>}
        {reviewStatuses.includes(selected.detail.status) && <div className={styles.actions}>{approving ? <div className={styles.reviewForm}>
          <label>Por qué se aprueba aunque falte dinero<TextArea autoFocus maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
          <p className={styles.reasonHint}>Las recargas quedarán pagadas completas. El motivo queda en el registro de la decisión.</p>
          <div><Button variant="neutral" onClick={closeApprove}>Cancelar</Button><Button disabled={!notes.trim() || busy} onClick={() => void approve()}><Check size={16} aria-hidden="true" />Confirmar aprobación</Button></div>
        </div> : rejecting ? <div className={styles.reviewForm}>
          <label>Motivo del rechazo<TextArea tone="danger" autoFocus maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <p className={styles.reasonHint}>El cliente recibirá este motivo y podrá subir otro comprobante.</p>
          <div><Button variant="neutral" onClick={closeReject}>Cancelar</Button><Button variant="danger" disabled={!reason.trim() || busy} onClick={() => void sendReject()}><X size={16} aria-hidden="true" />Confirmar rechazo</Button></div>
        </div> : <>
          <Button variant="danger-soft" disabled={busy} onClick={() => setRejecting(true)}><X size={17} aria-hidden="true" />Rechazar</Button>
          <Button disabled={busy || hardBlocked} title={hardBlocked ? "La evidencia duplicada no puede aprobarse" : undefined} onClick={() => void approve()}><Check size={17} />Aprobar transferencia</Button>
        </>}</div>}
        {hardBlocked && !rejecting && !approving && <p className={styles.error}>La aprobación está bloqueada: el comprobante o código bancario ya fue utilizado.</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </section>
    </div>
  </>;
}

const invoicedStatuses: readonly VerificationStatus[] = ["APROBADA", "VERIFICADA_AUTOMATICAMENTE"];

function PaymentDocumentsDownload({ receiptId, paymentCode }: { receiptId: string; paymentCode: string }) {
  const { state, start } = usePendingDownload(() => downloadTeamPaymentDocuments(receiptId, paymentCode));
  const errorId = useId();
  return <div className={styles.documents}>
    <TextButton size="body-sm" underline="hover" aria-disabled={state.status === "preparing"} aria-describedby={state.status === "error" ? errorId : undefined} onClick={() => void start()}>
      <Download size={15} aria-hidden="true" /><span aria-live="polite">{pendingDownloadLabel(state, "descargar facturas del pago (.zip)")}</span>
    </TextButton>
    <small>facturas emitidas + resumen del pago</small>
    {state.status === "error" && <p id={errorId} role="alert" className={state.retryable ? styles.documentsError : styles.documentsNotice}>{state.message}</p>}
  </div>;
}
