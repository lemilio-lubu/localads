"use client";

import { useState } from "react";
import { DownloadError } from "../../lib/auth-api";

export type PendingDownload = { status: "idle" | "preparing" } | { status: "error"; message: string; retryable: boolean };

const NOTHING_TO_DOWNLOAD = "PAYMENT_WITHOUT_INVOICES";

export function usePendingDownload(download: (() => Promise<void>) | undefined) {
  const [state, setState] = useState<PendingDownload>({ status: "idle" });

  async function start() {
    if (!download || state.status === "preparing") return;
    setState({ status: "preparing" });
    try {
      await download();
      setState({ status: "idle" });
    } catch (reason: unknown) {
      setState({
        status: "error",
        message: reason instanceof Error ? reason.message : "No fue posible preparar la descarga",
        retryable: !(reason instanceof DownloadError && reason.code === NOTHING_TO_DOWNLOAD),
      });
    }
  }

  return { state, start };
}

export function pendingDownloadLabel(state: PendingDownload, ready: string): string {
  if (state.status === "preparing") return "preparando…";
  return state.status === "error" && state.retryable ? "reintentar descarga" : ready;
}
