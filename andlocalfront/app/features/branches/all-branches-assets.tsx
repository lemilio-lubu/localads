"use client";

import Image from "next/image";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Avatar from "../../components/atoms/avatar";
import LoadError from "../../components/molecules/load-error";
import { branchParam, openOnArrival, useBranch } from "../../lib/branch-selection";
import { formatAmount } from "../../lib/format";
import { getMyPayablePayments, getMyWallet, getRechargeContext, type Branch, type PayablePayment, type RechargeContext, type RechargePlatform, type WalletResponse } from "../../lib/recharges-api";
import { usePlatformUpdates } from "../../lib/use-platform-updates";
import deck from "../../assets-dashboard.module.css";
import styles from "./all-branches-assets.module.css";

type BranchSummary = { branch: Branch; wallet: WalletResponse; context: RechargeContext | null; payable: PayablePayment[] };

const platformIcon: Record<RechargePlatform, { src: string; label: string }> = {
  META: { src: "/figma/meta.svg", label: "Meta" },
  GOOGLE: { src: "/figma/google.svg", label: "Google" },
  TIKTOK: { src: "/figma/tiktok.svg", label: "TikTok" },
};
/* Mismas medidas que el mazo de una sucursal (assets-dashboard). */
/* El color va por posición, no por nombre: con cinco tonos dos nombres
   pueden caer en el mismo y dos sucursales seguidas no se distinguirían. */
const TONES = 8;
const STRIP = 40;
const SELECTED_TOP = 16;
const readMetrics = (element: HTMLElement) => {
  const computed = getComputedStyle(element);
  const read = (name: string, fallback: number) => parseFloat(computed.getPropertyValue(name)) || fallback;
  return { stride: read("--card-stride", 112), cardHeight: read("--card-height", 304), openOverlap: read("--open-overlap", 32) };
};
const cents = (values: number[]) => values.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100;

/* «Tus activos» con «Todas las sucursales»: el mismo mazo de la billetera,
   con una tarjeta por sucursal en vez de por plataforma, y la del total con
   lo de todas y lo que queda por pagar. Tocar una la abre (sus plataformas y
   su crédito); cada plataforma lleva a su tarjeta en esa sucursal y «ver
   detalle» la elige en el filtro. El crédito no se
   suma: es de cada sucursal. */
/* En el celular, el hueco que el nombre deja libre a la derecha para el
   saldo: lo que ocupa el importe (unos 10,5px por carácter a ese tamaño),
   el margen de la tarjeta (24) y 12 de aire. Así el nombre solo baja a una
   segunda línea si de verdad no cabe junto a su importe. */
function amountReserve(amount: string) {
  return `${Math.ceil(amount.length * 10.5) + 36}px`;
}

/* El saldo total «cuenta» de 0 a su valor (0,6 s, frenando al final) la
   primera vez que se carga en la sesión; después, y con «reducir
   movimiento», sale directo. */
const COUNTED_KEY = "activos-total-contado";
function useCountUp(target: number, ready: boolean, still: boolean) {
  const [shown, setShown] = useState<number | null>(null);
  const played = useRef(false);
  useEffect(() => {
    if (!ready || still || played.current || sessionStorage.getItem(COUNTED_KEY)) return;
    played.current = true;
    sessionStorage.setItem(COUNTED_KEY, "1");
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.min(1, (now - start) / 600);
      setShown(progress < 1 ? target * (1 - Math.pow(1 - progress, 3)) : null);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => { cancelAnimationFrame(frame); setShown(null); };
  }, [ready, still, target]);
  return shown ?? target;
}

export default function AllBranchesAssets() {
  const { branches, select } = useBranch();
  const revision = usePlatformUpdates();
  const reduceMotion = useReducedMotion();
  const [summaries, setSummaries] = useState<BranchSummary[] | null>(null);
  const [error, setError] = useState("");
  const [reloads, setReloads] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [metrics, setMetrics] = useState({ stride: 112, cardHeight: 304, openOverlap: 32 });
  const observeDeck = useCallback((element: HTMLElement | null) => { if (!element) return; const observer = new ResizeObserver(() => setMetrics(readMetrics(element))); observer.observe(element); return () => observer.disconnect(); }, []);

  useEffect(() => {
    let active = true;
    Promise.all(branches.map(async (branch) => ({
      branch,
      wallet: await getMyWallet(branch.clientId),
      context: await getRechargeContext(branch.clientId).catch(() => null),
      payable: branch.accountType === "POSTPAGO" ? await getMyPayablePayments(branch.clientId).catch(() => []) : [],
    })))
      .then((next) => { if (active) { setSummaries(next); setError(""); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "No fue posible cargar tus activos"); });
    return () => { active = false; };
  }, [branches, revision, reloads]);

  const total = cents(summaries?.map((item) => item.wallet.balanceTotal) ?? []);
  const pending = cents(summaries?.map((item) => item.wallet.pendingTotal) ?? []);
  const shownTotal = useCountUp(total, summaries !== null, reduceMotion ?? false);
  const owed = summaries?.flatMap((item) => item.payable) ?? [];
  const owedTotal = cents(owed.map((payment) => payment.expectedAmount));
  const overdue = owed.filter((payment) => payment.status === "OVERDUE").length;
  /* Si toda la deuda es de una sucursal, el enlace abre sus facturas, donde
     se paga; si es de varias, la lista con todas. */
  const debtors = summaries?.filter((item) => item.payable.length > 0) ?? [];
  const invoicesHref = debtors.length === 1 ? `/flex/facturas?${branchParam}=${encodeURIComponent(debtors[0]!.branch.clientId)}` : "/flex/facturas";
  const route = branches.some((branch) => branch.accountType === "PREPAGO") ? "/prepago" : "/flex";

  const cards = summaries ?? branches.map((branch) => ({ branch, wallet: null, context: null, payable: [] }));
  const others = cards.filter((item) => item.branch.clientId !== selected);
  const stripTop = (order: number) => SELECTED_TOP + metrics.cardHeight - metrics.openOverlap + order * STRIP;
  const order = (clientId: string) => others.findIndex((item) => item.branch.clientId === clientId);
  const positionFor = (clientId: string, index: number) => !selected ? index * metrics.stride : clientId === selected ? SELECTED_TOP : stripTop(order(clientId));
  const layerFor = (clientId: string, index: number) => !selected ? index + 1 : clientId === selected ? 1 : order(clientId) + 2;
  const totalTop = selected ? stripTop(others.length) : null;

  return <>
    <section className={`${deck.assetDeck} ${styles.deck}`} ref={observeDeck} data-has-selection={selected !== null} style={{ "--card-count": Math.max(cards.length, 1), ...(totalTop === null ? {} : { "--total-top": `${totalTop}px` }) } as CSSProperties} aria-label="Balance de todas tus sucursales" aria-busy={!summaries && !error}>
      <div className={deck.deckBase} aria-hidden="true" />
      {cards.map(({ branch, wallet, context, payable }, index) => {
        const open = selected === branch.clientId;
        const credit = context?.account.type === "POSTPAGO" ? context.account : null;
        const late = payable.some((payment) => payment.status === "OVERDUE");
        const active = wallet?.pautas.filter((pauta) => pauta.status === "ACTIVE") ?? [];
        return <motion.div
          key={branch.clientId}
          className={`${deck.deckSlot} ${styles.card}`}
          data-tone={(index % TONES) + 1}
          data-selected={open}
          style={{ zIndex: layerFor(branch.clientId, index), "--amount-reserve": amountReserve(wallet ? formatAmount(wallet.balanceTotal) : "…") } as CSSProperties}
          initial={false}
          animate={{ transform: `translate3d(0, ${positionFor(branch.clientId, index)}px, 0)` }}
          transition={reduceMotion ? { duration: 0 } : { duration: .22, ease: [.23, 1, .32, 1] }}
        >
          <button type="button" className={styles.toggle} aria-expanded={open} aria-label={open ? `Cerrar ${branch.name}` : `Abrir ${branch.name}`} onClick={() => setSelected((current) => current === branch.clientId ? null : branch.clientId)} />
          <span className={styles.who}>
            <Avatar name={branch.name} />
            <span><strong>{branch.name}</strong><span className={styles.chip} data-late={late || undefined}>{late ? "pago vencido" : branch.accountType === "POSTPAGO" ? "pospago" : "prepago"}</span></span>
          </span>
          <span className={styles.balance}>
            <small>saldo en plataformas</small>
            <strong>{wallet ? formatAmount(wallet.balanceTotal) : "…"}</strong>
            {wallet && wallet.pendingTotal > 0 && <small className={styles.pending}>+ {formatAmount(wallet.pendingTotal)} en camino</small>}
          </span>
          {open && <span className={styles.more}>
            <span className={styles.platforms}>
              {active.length
                ? active.map((pauta) => <button type="button" key={pauta.id} aria-label={`Ver ${platformIcon[pauta.platform].label} de ${branch.name}`} onClick={() => { openOnArrival(pauta.id); select(branch.clientId); }}><i><Image src={platformIcon[pauta.platform].src} alt="" width={14} height={14} /></i>{platformIcon[pauta.platform].label} {formatAmount(pauta.currentBalance)}</button>)
                : <span>sin pautas activas</span>}
            </span>
            <p className={styles.credit}>{credit ? <>crédito disponible <b>{formatAmount(credit.creditAvailable)}</b><span className={styles.limit}> de {formatAmount(credit.creditLimit)}</span> · {credit.creditDays} días</> : "pagas antes de cada recarga"}</p>
            <button type="button" className={styles.go} onClick={() => select(branch.clientId)}><span className={styles.goLabel}>ver detalle de {branch.name}</span><span className={styles.goArrow} aria-hidden="true">→</span></button>
          </span>}
        </motion.div>;
      })}
      {/* El total va por encima de todas: su z-index fijo (4) es del mazo de
          plataformas, que tiene como mucho 3; con 5 sucursales o más la última
          lo tapaba. */}
      <article className={`${deck.assetCard} ${deck.totalCard}`} style={{ zIndex: cards.length + 2 }}><span className={deck.cardContent}>
        <span className={deck.totalBalance}>
          <span>{error ? "balance no disponible" : summaries ? `saldo total · ${branches.length} sucursales` : "consultando balance…"}</span>
          <strong>{error ? "—" : formatAmount(shownTotal)}</strong>
          {!error && pending > 0 && <small className={deck.pendingTotal}>+ {formatAmount(pending)} en camino</small>}
        </span>
        <Link href={route}>recarga ahora</Link>
        <span className={deck.creditLine}>
          {owed.length > 0 && <>por pagar <b>{formatAmount(owedTotal)}</b>{overdue > 0 && <> · <span className={styles.late}>{overdue === 1 ? "1 pago vencido" : `${overdue} pagos vencidos`}</span></>} · <Link className={styles.invoices} href={invoicesHref}>ver tus facturas</Link></>}
          {branches.some((branch) => branch.accountType === "POSTPAGO") && <small>El crédito es de cada sucursal: lo ves al abrir su tarjeta.</small>}
        </span>
      </span></article>
    </section>
    {error && <LoadError className={deck.loadError} title="No pudimos cargar tus activos" message={error} frame="control" onRetry={() => { setError(""); setReloads((value) => value + 1); }} />}
  </>;
}
