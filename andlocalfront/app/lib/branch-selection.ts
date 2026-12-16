"use client";

import { createContext, useContext } from "react";
import type { AccountType } from "../design-system/types";
import type { Branch } from "./recharges-api";

export const branchParam = "sucursal";

export type BranchSelection = {
  branches: readonly Branch[];
  branch: Branch | null;
  select: (clientId: string | null) => void;
};

export const BranchContext = createContext<BranchSelection | null>(null);

export function useBranch(): BranchSelection {
  const selection = useContext(BranchContext);
  if (!selection) throw new Error("useBranch fuera de AccountShell");
  return selection;
}

export const routeOf = (branch: Pick<Branch, "accountType">): AccountType => branch.accountType === "PREPAGO" ? "prepago" : "flex";

export function branchFrom(branches: readonly Branch[], requested: string | null): Branch | null {
  if (branches.length === 1) return branches[0]!;
  return branches.find((branch) => branch.clientId === requested) ?? null;
}

export function useBranchHref() {
  const selection = useContext(BranchContext);
  const clientId = selection && selection.branches.length > 1 ? selection.branch?.clientId : undefined;
  return (path: string) => clientId ? `${path}${path.includes("?") ? "&" : "?"}${branchParam}=${encodeURIComponent(clientId)}` : path;
}

let openOnArrivalTarget: { clientId: string; pautaId: string } | null = null;
export function openOnArrival(clientId: string, pautaId: string) { openOnArrivalTarget = { clientId, pautaId }; }
export function takeOpenOnArrival(clientId: string): string | null {
  const target = openOnArrivalTarget;
  if (!target || target.clientId !== clientId) return null;
  openOnArrivalTarget = null;
  return target.pautaId;
}
