"use client";

import { createContext, useContext } from "react";
import type { AccountType } from "../design-system/types";
import type { Branch } from "./recharges-api";

/* Multicuenta: el filtro de sucursal del portal. Vive en la dirección
   (`?sucursal=<clientId>`), así cada pestaña ve lo suyo, un enlace lo
   conserva y el token no guarda ninguna «sucursal activa». Sin el parámetro,
   «Todas las sucursales». Quien tiene una sola la tiene siempre elegida. */
export const branchParam = "sucursal";

export type BranchSelection = {
  branches: readonly Branch[];
  /* null = «Todas las sucursales» (solo posible con dos o más). */
  branch: Branch | null;
  select: (clientId: string | null) => void;
};

export const BranchContext = createContext<BranchSelection | null>(null);

export function useBranch(): BranchSelection {
  const selection = useContext(BranchContext);
  if (!selection) throw new Error("useBranch fuera de AccountShell");
  return selection;
}

/* La ruta del portal que corresponde al tipo de la sucursal. */
export const routeOf = (branch: Pick<Branch, "accountType">): AccountType => branch.accountType === "PREPAGO" ? "prepago" : "flex";

/* La sucursal elegida en la dirección, si es una de las suyas. */
export function branchFrom(branches: readonly Branch[], requested: string | null): Branch | null {
  if (branches.length === 1) return branches[0]!;
  return branches.find((branch) => branch.clientId === requested) ?? null;
}

/* Un enlace del portal que conserva la sucursal elegida. Fuera del portal
   (sin filtro) devuelve la ruta tal cual. */
export function useBranchHref() {
  const selection = useContext(BranchContext);
  const clientId = selection && selection.branches.length > 1 ? selection.branch?.clientId : undefined;
  return (path: string) => clientId ? `${path}${path.includes("?") ? "&" : "?"}${branchParam}=${encodeURIComponent(clientId)}` : path;
}

/* Desde «Todas las sucursales», pulsar una plataforma de una sucursal lleva
   a esa sucursal con la tarjeta de esa plataforma ya abierta. El mazo de la
   sucursal lo recoge una sola vez al cargar. */
const OPEN_ON_ARRIVAL = "activos-abrir-pauta";
export function openOnArrival(pautaId: string) { sessionStorage.setItem(OPEN_ON_ARRIVAL, pautaId); }
export function takeOpenOnArrival(): string | null {
  const pautaId = sessionStorage.getItem(OPEN_ON_ARRIVAL);
  sessionStorage.removeItem(OPEN_ON_ARRIVAL);
  return pautaId;
}
