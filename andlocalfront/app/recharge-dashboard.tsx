"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import AccountShell from "./account-shell";
import Button from "./components/atoms/button";
import ModalShell from "./components/organisms/modal-shell";
import { PaymentAccountView, paymentDestinationLabel } from "./features/payments/payment-account-panel";
import RechargeConfirmModal from "./recharge-confirm-modal";
import { usePlatformUpdates } from "./lib/use-platform-updates";
import { usePaymentAccount } from "./lib/use-payment-account";
import type { AccountType } from "./design-system/types";
import { createActivationRequest, createPostpaidTransaction, createPrepaidTransaction, getActivationRequests, getRechargeContext, getMyPautas, type ActivationRequest, type PautaResponse, type RechargeContext, type RechargePlatform } from "./lib/recharges-api";
import { formatAmount, formatPercent } from "./lib/format";
import { paymentStatusLabel } from "./lib/status-labels";
import { createAttemptKeys } from "./lib/idempotency";
import styles from "./recharge-dashboard.module.css";
import { TextInput } from "./components/atoms/text-field";
import TextButton from "./components/atoms/text-button";
import TextLink from "./components/atoms/text-link";
import Checkbox from "./components/molecules/checkbox";
import { useBranch, useBranchHref } from "./lib/branch-selection";
import BranchChooser from "./features/branches/branch-chooser";
import type { Branch } from "./lib/recharges-api";
import { platformLogo } from "./lib/platform-logos";
import RechargeBillTo from "./features/billing/recharge-bill-to";
import { billingBookLead, sharedBranchCount } from "./features/billing/billing-book-state";
import { useBillingChoice } from "./lib/use-billing-choice";
import type { BillingChoice } from "./lib/billing-profiles-api";

const platforms: Array<{ id: RechargePlatform; label: string; icon: string }> = [
  { id: "META", label: "Meta", icon: platformLogo("META", "oscuro") },
  { id: "GOOGLE", label: "Google", icon: platformLogo("GOOGLE", "oscuro") },
  { id: "TIKTOK", label: "TikTok", icon: platformLogo("TIKTOK", "oscuro") },
];



export default function RechargeDashboard({ accountType }: { accountType: AccountType }) {
  return <AccountShell accountType={accountType} activePage="recharge"><RechargeContent accountType={accountType} /></AccountShell>;
}

function RechargeContent({ accountType }: { accountType: AccountType }) {
  const { branch, branches, select } = useBranch();
  if (!branch) return <BranchChooser title="recargar" question="¿Para qué sucursal?" branches={branches} onChoose={select} detail={(item) => item.accountType === "POSTPAGO" ? "pospago · recargas ahora, pagas a crédito" : "prepago · pagas antes de recargar"} />;
  return <RechargeForm accountType={accountType} branch={branch} canChange={branches.length > 1} />;
}

function RechargeForm({ accountType, branch, canChange }: { accountType: AccountType; branch: Branch; canChange: boolean }) {
  const revision = usePlatformUpdates();
  const href = useBranchHref();
  const { clientId, accountId } = branch;
  const isPrepaid = accountType === "prepago";
  const { branches } = useBranch();
  const billing = useBillingChoice(clientId);
  const [sentBilling, setSentBilling] = useState<BillingChoice | null>(null);
  const [paymentAccount, retryPaymentAccount] = usePaymentAccount(isPrepaid, clientId);
  const [pautas, setPautas] = useState<PautaResponse[]>([]);
  const [requests, setRequests] = useState<ActivationRequest[]>([]);
  const [context, setContext] = useState<RechargeContext | null>(null);
  const [amounts, setAmounts] = useState<Record<RechargePlatform, string>>({ META: "", GOOGLE: "", TIKTOK: "" });
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirmStep, setConfirmStep] = useState<"confirm" | "sending" | "done" | null>(null);
  const [confirmError, setConfirmError] = useState("");
  /* Las tasas se piden aparte y pueden fallar solas: sin este aviso el total se
     quedaba en «Calculando total…» para siempre, sin decir nada. */
  const [ratesFailed, setRatesFailed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  function retry() { setLoading(true); setError(""); setRatesFailed(false); setReloadToken((value) => value + 1); }
  const [activationPlatform, setActivationPlatform] = useState<RechargePlatform | null>(null);
  const [activationError, setActivationError] = useState("");
  const [activation, setActivation] = useState({ requesterName: "", externalAccountId: "", phone: "", firstRechargeAmount: "" });
  const fileInput = useRef<HTMLInputElement>(null);
  /* Una clave por intento: reintentar la misma recarga reutiliza la clave y el
     servidor devuelve la que ya creó, en vez de crear otra. */
  const [attemptKeys] = useState(createAttemptKeys);
  const closeActivation = useCallback(() => { if (!submitting) setActivationPlatform(null); }, [submitting]);
  const selectedPlatform = platforms.find(({ id }) => id === activationPlatform);
  const reactivating = pautas.find((pauta) => pauta.platform === activationPlatform)?.status === "INACTIVE";
  const previousPautas = useRef<PautaResponse[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([getMyPautas(clientId), getActivationRequests(accountId), getRechargeContext(clientId).catch(() => { if (active) setRatesFailed(true); return null; })])
      .then(([nextPautas, nextRequests, nextContext]) => { if (active) {
        setError("");
        setContext(nextContext);
        if (nextContext) setRatesFailed(false);
        const removed = previousPautas.current.some((old) => old.status === "ACTIVE" && !nextPautas.some((pauta) => pauta.id === old.id && pauta.status === "ACTIVE"));
        if (removed) { setAcceptedTerms(false); setMessage("Una plataforma fue desactivada. Revisa los montos antes de continuar."); }
        setAmounts((current) => Object.fromEntries(platforms.map(({ id }) => [id, nextPautas.some((pauta) => pauta.platform === id && pauta.status === "ACTIVE") ? current[id] : ""])) as Record<RechargePlatform, string>);
        previousPautas.current = nextPautas;
        setPautas(nextPautas); setRequests(nextRequests);
        setActivationPlatform((current) => nextPautas.some((pauta) => pauta.platform === current && pauta.status === "ACTIVE") ? null : current);
      } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "No fue posible cargar tus pautas"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accountId, clientId, revision, reloadToken]);

  const activePautas = useMemo(() => new Map(pautas.filter((pauta) => pauta.status === "ACTIVE").map((pauta) => [pauta.platform, pauta])), [pautas]);
  const lines = platforms.flatMap(({ id }) => {
    const pauta = activePautas.get(id);
    const amount = Number(amounts[id]);
    return pauta && amount > 0 ? [{ pautaId: pauta.id, platform: id, amount }] : [];
  });
  const investment = lines.reduce((sum, item) => sum + item.amount, 0);
  // Las tasas llegan del backend para que la previsualizacion no se desvie de
  // lo que realmente se facturara. Sin contexto no se muestra desglose.
  const rates = context?.rates;
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const breakdown = rates && investment > 0
    ? (() => {
        const isd = round2(investment * rates.isd);
        const agencyFee = round2(investment * rates.agencyFee);
        const vatBase = round2(investment + isd + agencyFee);
        const vat = round2(vatBase * rates.vat);
        return { isd, agencyFee, vat, total: round2(vatBase + vat) };
      })()
    : null;
  const estimatedTotal = breakdown?.total ?? null;
  const creditAvailable = context && context.account.type === "POSTPAGO" ? context.account.creditAvailable : null;
  const exceedsCredit = creditAvailable !== null && estimatedTotal !== null && estimatedTotal > creditAvailable;
  const canSubmit = !loading && !submitting && acceptedTerms && lines.length > 0 && !exceedsCredit && (!isPrepaid || receipt !== null);

  /* «recargar» no envía: abre la confirmación con el monto de cada plataforma,
     y la recarga sale solo cuando el cliente desliza para confirmar. */
  function submitRecharge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    setError(""); setMessage(""); setConfirmError(""); setConfirmStep("confirm");
  }

  async function confirmRecharge() {
    if (!canSubmit || confirmStep !== "confirm") return;
    setConfirmStep("sending"); setConfirmError("");
    setSubmitting(true);
    const billingProfileId = billing.choice?.id;
    setSentBilling(billing.choice);
    const signature = JSON.stringify({
      accountId, isPrepaid, billingProfileId: billingProfileId ?? null,
      lines: lines.map((line) => [line.pautaId, line.platform, line.amount.toFixed(2)]),
      receipt: isPrepaid && receipt ? [receipt.name, receipt.size, receipt.lastModified, receipt.type] : null,
    });
    const idempotencyKey = attemptKeys.keyFor(signature);
    try {
      const transaction = isPrepaid && receipt
        ? await createPrepaidTransaction(accountId, lines, receipt, idempotencyKey, billingProfileId)
        : await createPostpaidTransaction(accountId, lines, idempotencyKey, billingProfileId);
      attemptKeys.settle();
      const pautas = `${transaction.details.length} ${transaction.details.length === 1 ? "pauta" : "pautas"}`;
      setMessage(transaction.receipt?.code
        ? `Pago ${transaction.receipt.code} enviado: recarga de ${pautas}. Estado del pago: ${paymentStatusLabel(transaction.payment.status).toLowerCase()}.`
        : `Recarga de ${pautas} creada. Estado del pago: ${paymentStatusLabel(transaction.payment.status).toLowerCase()}.`);
      setAmounts({ META: "", GOOGLE: "", TIKTOK: "" }); setAcceptedTerms(false); setReceipt(null); billing.resetToDefault();
      if (fileInput.current) fileInput.current.value = "";
      setConfirmStep("done");
    } catch (reason) {
      // El error se queda en la confirmación, junto al deslizador, para
      // reintentar sin volver a rellenar nada.
      setConfirmError(reason instanceof Error ? reason.message : "No fue posible procesar la recarga");
      billing.retry();
      setConfirmStep("confirm");
    }
    finally { setSubmitting(false); }
  }

  async function submitActivation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activationPlatform || submitting) return;
    setSubmitting(true); setActivationError(""); setMessage("");
    try {
      const created = await createActivationRequest({ accountId, platform: activationPlatform, requesterName: activation.requesterName, externalAccountId: activation.externalAccountId, phone: activation.phone, firstRechargeAmount: Number(activation.firstRechargeAmount) });
      setRequests((current) => [created, ...current]);
      setMessage(`Solicitud de ${created.kind === "REACTIVATION" ? "reactivación" : "activación"} de ${activationPlatform} enviada. El administrador revisará tu solicitud.`);
      setActivationPlatform(null);
    } catch (reason) { setActivationError(reason instanceof Error ? reason.message : "No fue posible solicitar la activación"); }
    finally { setSubmitting(false); }
  }

  function selectReceipt(event: ChangeEvent<HTMLInputElement>) { setReceipt(event.target.files?.[0] ?? null); setError(""); setMessage(""); }
  function openRequest(platform: RechargePlatform) { return requests.find((request) => request.platform === platform && ["PENDING", "IN_REVIEW"].includes(request.status)); }

  return (
      <section className={`${styles.rechargePanel} ${isPrepaid ? styles.prepaidPanel : ""}`} aria-labelledby="recharge-title">
        <header className={styles.heading}>
          <h1 id="recharge-title">sistema de recargas</h1>
          {exceedsCredit && creditAvailable !== null && context && <p className={`${styles.creditInfo} ${styles.creditExceeded}`} role="alert">
            El total supera tu crédito disponible de {formatAmount(creditAvailable)}. Reduce los montos para continuar.
          </p>}
        </header>

        <form onSubmit={submitRecharge} className={styles.form}>
          <div className={styles.fields} aria-busy={loading}>
            {platforms.map(({ id, label, icon }) => {
              const pauta = activePautas.get(id);
              const pending = openRequest(id);
              const existing = pautas.find((item) => item.platform === id);
              const requiresReview = existing && ["SUSPENDED", "PENDING_ACTIVATION"].includes(existing.status);
              if (!pauta) return (
                <button key={id} type="button" className={`${styles.activationButton} ${styles[id.toLowerCase()]}`} disabled={Boolean(pending) || Boolean(requiresReview) || loading} aria-haspopup="dialog" onClick={() => { setActivationError(""); setActivation({ requesterName: "", externalAccountId: existing?.externalAccountId ?? "", phone: "", firstRechargeAmount: "" }); setActivationPlatform(id); }}>
                  <Image src={icon} alt="" width={28} height={28} /><span>{loading ? `Cargando ${label}…` : pending ? `${label}: ${pending.kind === "REACTIVATION" ? "reactivación" : "activación"} ${pending.status === "PENDING" ? "pendiente" : "en revisión"}` : requiresReview ? `${label}: requiere revisión administrativa` : existing?.status === "INACTIVE" ? `solicitar reactivación de ${label.toLowerCase()}` : `desbloquea ${label.toLowerCase()} local ads`}</span>
                </button>
              );
              return (
                <label key={id} className={styles.platformField} htmlFor={`${id}-amount`}>
                  <Image src={platformLogo(id)} alt="" width={30} height={30} /><span className={styles.currency}>$</span>
                  <TextInput surface="bare" id={`${id}-amount`} type="number" inputMode="decimal" min="0" step="0.01" placeholder="500" value={amounts[id]} onChange={(event) => { setAmounts((current) => ({ ...current, [id]: event.target.value })); setMessage(""); setError(""); }} aria-label={`Monto para ${label}`} />
                  <span className={styles.currentBalance}>{label}<b>saldo {formatAmount(pauta.currentBalance)}</b></span>
                </label>
              );
            })}
          </div>

          {rates && investment === 0 && <p className={styles.ratesHint}>Sobre tu inversión se aplican ISD {formatPercent(rates.isd)}, comisión AND {formatPercent(rates.agencyFee)} e IVA {formatPercent(rates.vat)}.</p>}
          {investment > 0 && <div className={styles.summary}>
            <span>Inversión en pautas <b>{formatAmount(investment)}</b></span>
            {breakdown ? <>
              <span>ISD ({formatPercent(rates!.isd)}) <b>{formatAmount(breakdown.isd)}</b></span>
              <span>Comisión AND ({formatPercent(rates!.agencyFee)}) <b>{formatAmount(breakdown.agencyFee)}</b></span>
              <span>IVA ({formatPercent(rates!.vat)}) <b>{formatAmount(breakdown.vat)}</b></span>
              <strong>Total a pagar {formatAmount(breakdown.total)}</strong>
            </> : ratesFailed ? <span className={styles.ratesError}>No pudimos calcular el total. <TextButton size="inherit" tone="inherit" onClick={retry}>reintentar</TextButton></span> : <strong>Calculando total…</strong>}
          </div>}
          {isPrepaid && breakdown && <div className={styles.paymentCard}><PaymentAccountView state={paymentAccount} retry={retryPaymentAccount} amount={breakdown.total} /></div>}
          {isPrepaid && <button type="button" className={`${styles.uploadArea} ${receipt ? styles.hasReceipt : ""}`} onClick={() => fileInput.current?.click()}>
            <input ref={fileInput} type="file" accept="image/*,.pdf" onChange={selectReceipt} tabIndex={-1} />
            <Image src="/figma/attachment.svg" alt="" width={36} height={36} /><span>{receipt?.name ?? "adjuntar comprobante"}</span><small className={styles.uploadHint}>JPG, PNG o PDF · hasta 5 MB</small>
          </button>}

          <RechargeBillTo clientId={clientId} billing={billing} postpaid={!isPrepaid} creditOwner={branch.company ? branch.name : null} lead={billingBookLead(branch.company, sharedBranchCount(branches, branch.company), "picker")} disabled={submitting} />
          <Checkbox className={styles.terms} checked={acceptedTerms} onChange={setAcceptedTerms}>He leído términos y condiciones</Checkbox>
          <Button variant="elevated" size="cta" className={styles.submitButton} type="submit" disabled={!canSubmit}>{submitting ? "Procesando…" : "recargar"}</Button>
          {!canSubmit && !submitting && !loading && <p className={styles.submitHint}>{
            lines.length === 0 ? "Escribe un monto mayor que cero en al menos una plataforma."
            : isPrepaid && !receipt ? "Adjunta el comprobante de tu transferencia."
            : !acceptedTerms ? "Acepta los términos y condiciones para continuar."
            : ""
          }</p>}
          {!(isPrepaid && breakdown) && <TextLink className={styles.payLink} tone="muted" weight="regular" href={href(`/${accountType}/pagar`)}>ver datos de pago</TextLink>}
          <p className={styles.formStatus} role="status" aria-live="polite">{loading ? "Cargando pautas…" : message}</p>
          {error && <p className={`${styles.formStatus} ${styles.error}`} role="alert">{error} <TextButton size="inherit" tone="inherit" onClick={retry}>reintentar</TextButton></p>}
        </form>

        <RechargeConfirmModal step={confirmStep} lines={lines} prepaid={isPrepaid} destination={paymentAccount.status === "ready" ? paymentDestinationLabel(paymentAccount.data.account) : null} payHref={href(`/${accountType}/pagar`)} branchName={canChange ? branch.name : null} billedTo={confirmStep === "confirm" ? billing.choice : sentBilling} error={confirmError} onConfirm={() => void confirmRecharge()} onClose={() => { setConfirmStep(null); setConfirmError(""); setSentBilling(null); }} />
        <ModalShell open={Boolean(activationPlatform)} labelledBy="activation-title" className={`${styles.activationModal} ${activationPlatform ? styles[activationPlatform.toLowerCase()] : ""}`} onClose={closeActivation}>
          {selectedPlatform && <form className={styles.activationPanel} onSubmit={submitActivation} aria-busy={submitting}>
            <header className={styles.activationHeading}>
              <Image src={platformLogo(selectedPlatform.id)} alt="" width={37} height={43} />
              <h2 id="activation-title">{reactivating ? "Reactiva" : "Solicita"} Local Ads para {selectedPlatform.label}</h2>
            </header>
            <p className={styles.activationDescription}>{reactivating ? <>Solicita volver a activar tu plataforma. Conservas tu saldo e historial.<br />Las recargas en stop deberán ser reanudadas manualmente por el administrador.</> : <>Una gran oportunidad para pautar en {selectedPlatform.label} con factura local en Ecuador.<br />Optimiza tu inversión publicitaria y aprovecha sus beneficios tributarios con Local Ads.</>}</p>
            <label><TextInput surface="elevated" shape="pill" size="auto" required autoComplete="name" minLength={2} disabled={submitting} value={activation.requesterName} onChange={(e) => setActivation((v) => ({ ...v, requesterName: e.target.value }))} /><span>nombre de la persona solicitante</span></label>
            <label><TextInput surface="elevated" shape="pill" size="auto" required disabled={submitting} readOnly={reactivating && Boolean(pautas.find((pauta) => pauta.platform === activationPlatform)?.externalAccountId)} value={activation.externalAccountId} onChange={(e) => setActivation((v) => ({ ...v, externalAccountId: e.target.value }))} /><span>ID de la cuenta de {selectedPlatform.label}</span></label>
            <label><TextInput surface="elevated" shape="pill" size="auto" required type="number" inputMode="decimal" min="0.01" step="0.01" disabled={submitting} value={activation.firstRechargeAmount} onChange={(e) => setActivation((v) => ({ ...v, firstRechargeAmount: e.target.value }))} /><span>{reactivating ? "monto de referencia para la próxima recarga" : "monto de la primera recarga"}</span></label>
            <label><TextInput surface="elevated" shape="pill" size="auto" required type="tel" autoComplete="tel" disabled={submitting} value={activation.phone} onChange={(e) => setActivation((v) => ({ ...v, phone: e.target.value }))} /><span>número de teléfono</span></label>
            <div className={styles.activationActions}><Button variant="elevated" size="cta" className={styles.activationSubmit} type="submit" disabled={submitting}>{submitting ? "Enviando…" : reactivating ? "solicitar reactivación" : "solicitar la cuenta"}</Button></div>
            {activationError && <p className={styles.activationError} role="alert">{activationError}</p>}
          </form>}
        </ModalShell>
      </section>
  );
}
