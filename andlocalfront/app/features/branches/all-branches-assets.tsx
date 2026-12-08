"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import Avatar from "../../components/atoms/avatar";
import LoadError from "../../components/molecules/load-error";
import PlatformPill from "../../components/atoms/platform-pill";
import { useBranch } from "../../lib/branch-selection";
import { formatAmount } from "../../lib/format";
import { getMyWallet, getRechargeContext, type Branch, type RechargeContext, type WalletResponse } from "../../lib/recharges-api";
import { usePlatformUpdates } from "../../lib/use-platform-updates";
import styles from "./all-branches-assets.module.css";

type BranchSummary = { branch: Branch; wallet: WalletResponse; context: RechargeContext | null };

/* «Tus activos» con «Todas las sucursales»: arriba el saldo de todas juntas
   (lo que era la portada) y debajo una tarjeta por sucursal. Tocar una la
   elige en el filtro y se ve su mazo de siempre. El crédito no se suma: es de
   cada sucursal. */
export default function AllBranchesAssets() {
  const { branches, select } = useBranch();
  const revision = usePlatformUpdates();
  const [summaries, setSummaries] = useState<BranchSummary[] | null>(null);
  const [error, setError] = useState("");
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all(branches.map(async (branch) => ({
      branch,
      wallet: await getMyWallet(branch.clientId),
      context: await getRechargeContext(branch.clientId).catch(() => null),
    })))
      .then((next) => { if (active) { setSummaries(next); setError(""); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "No fue posible cargar tus activos"); });
    return () => { active = false; };
  }, [branches, revision, reloads]);

  const total = summaries?.reduce((sum, item) => sum + item.wallet.balanceTotal, 0) ?? 0;
  const pending = summaries?.reduce((sum, item) => sum + item.wallet.pendingTotal, 0) ?? 0;
  const route = branches.some((branch) => branch.accountType === "PREPAGO") ? "/prepago" : "/flex";

  return <section className={styles.page} aria-label="Balance de todas tus sucursales" aria-busy={!summaries && !error}>
    <article className={styles.total}>
      <span className={styles.totalLabel}>{summaries ? `saldo total en plataformas · ${branches.length} sucursales` : error ? "balance no disponible" : "consultando balance…"}</span>
      <strong className={styles.totalAmount}>{error ? "—" : formatAmount(total)}</strong>
      {pending > 0 && <small className={styles.pending}>+ {formatAmount(pending)} en camino</small>}
      <Link className={styles.recharge} href={route}>recarga ahora</Link>
      <small className={styles.note}>El crédito es de cada sucursal: lo ves al elegirla.</small>
    </article>

    {error && <LoadError title="No pudimos cargar tus activos" message={error} frame="control" onRetry={() => { setError(""); setReloads((value) => value + 1); }} />}

    <div className={styles.list}>
      {(summaries ?? branches.map((branch) => ({ branch, wallet: null, context: null }))).map(({ branch, wallet, context }) => {
        const active = wallet?.pautas.filter((pauta) => pauta.status === "ACTIVE") ?? [];
        const credit = context?.account.type === "POSTPAGO" ? context.account : null;
        return <button key={branch.clientId} type="button" className={styles.branch} onClick={() => select(branch.clientId)} aria-label={`Ver los activos de ${branch.name}`}>
          <span className={styles.who}>
            <Avatar name={branch.name} />
            <span><strong>{branch.name}</strong><small>{branch.accountType === "POSTPAGO" ? "pospago" : "prepago"}</small></span>
          </span>
          <span className={styles.balance}>
            <small>saldo en plataformas</small>
            <strong>{wallet ? formatAmount(wallet.balanceTotal) : "…"}</strong>
            {wallet && wallet.pendingTotal > 0 && <small className={styles.branchPending}>+ {formatAmount(wallet.pendingTotal)} en camino</small>}
          </span>
          <span className={styles.platforms}>
            {wallet && (active.length
              ? active.map((pauta) => <span key={pauta.id}><PlatformPill platform={pauta.platform.toLowerCase() as "meta" | "google" | "tiktok"} size="compact" />{formatAmount(pauta.currentBalance)}</span>)
              : <small>sin pautas activas</small>)}
          </span>
          {credit && <small className={styles.credit}>crédito disponible <b>{formatAmount(credit.creditAvailable)}</b> de {formatAmount(credit.creditLimit)} · {credit.creditDays} días</small>}
          <span className={styles.go}>ver sus tarjetas <ChevronRight size={16} aria-hidden="true" /></span>
        </button>;
      })}
    </div>
  </section>;
}
