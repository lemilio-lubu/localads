import { renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { BranchContext, branchFrom, branchParam, openOnArrival, routeOf, takeOpenOnArrival, useBranch, useBranchHref, type BranchSelection } from "./branch-selection";
import type { Branch } from "./recharges-api";

const norte: Branch = { clientId: "norte", accountId: "a1", accountType: "PREPAGO", name: "Norte", company: "Migo" };
const sur: Branch = { clientId: "sur id", accountId: "a2", accountType: "POSTPAGO", name: "Sur", company: "Migo" };

function withSelection(selection: BranchSelection) {
  return function SelectionProvider({ children }: { children: ReactNode }) {
    return createElement(BranchContext.Provider, { value: selection }, children);
  };
}

describe("sucursal elegida", () => {
  it("la sucursal viaja en el parámetro «sucursal»", () => {
    expect(branchParam).toBe("sucursal");
  });

  it("el tipo de cuenta decide la ruta del portal", () => {
    expect(routeOf(norte)).toBe("prepago");
    expect(routeOf(sur)).toBe("flex");
  });

  it("con una sola sucursal, siempre es esa, pida lo que pida la dirección", () => {
    expect(branchFrom([norte], null)).toBe(norte);
    expect(branchFrom([norte], "otra")).toBe(norte);
  });

  it("con varias, la pedida si es suya; si no, «Todas las sucursales» (null)", () => {
    expect(branchFrom([norte, sur], "sur id")).toBe(sur);
    expect(branchFrom([norte, sur], "ajena")).toBeNull();
    expect(branchFrom([norte, sur], null)).toBeNull();
  });

  it("useBranch fuera del portal falla con un mensaje claro", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderHook(() => useBranch())).toThrow("useBranch fuera de AccountShell");
  });

  it("useBranch dentro del portal devuelve la selección", () => {
    const selection: BranchSelection = { branches: [norte, sur], branch: sur, select: vi.fn() };
    const { result } = renderHook(() => useBranch(), { wrapper: withSelection(selection) });
    expect(result.current).toBe(selection);
  });
});

describe("enlaces que conservan la sucursal", () => {
  it("fuera del portal la ruta queda igual", () => {
    const { result } = renderHook(() => useBranchHref());
    expect(result.current("/prepago/activos")).toBe("/prepago/activos");
  });

  it("con una sola sucursal no añade el parámetro", () => {
    const { result } = renderHook(() => useBranchHref(), { wrapper: withSelection({ branches: [norte], branch: norte, select: vi.fn() }) });
    expect(result.current("/prepago")).toBe("/prepago");
  });

  it("en «Todas las sucursales» no añade el parámetro", () => {
    const { result } = renderHook(() => useBranchHref(), { wrapper: withSelection({ branches: [norte, sur], branch: null, select: vi.fn() }) });
    expect(result.current("/flex")).toBe("/flex");
  });

  it("con una sucursal elegida la añade codificada, con ? o & según la ruta", () => {
    const { result } = renderHook(() => useBranchHref(), { wrapper: withSelection({ branches: [norte, sur], branch: sur, select: vi.fn() }) });
    expect(result.current("/flex")).toBe("/flex?sucursal=sur%20id");
    expect(result.current("/flex?pagina=2")).toBe("/flex?pagina=2&sucursal=sur%20id");
  });
});

describe("abrir una plataforma al llegar a la sucursal", () => {
  it("solo la recoge la sucursal para la que se pidió, y una sola vez", () => {
    expect(takeOpenOnArrival("norte")).toBeNull();
    openOnArrival("norte", "pauta-meta");
    expect(takeOpenOnArrival("sur id")).toBeNull();
    expect(takeOpenOnArrival("norte")).toBe("pauta-meta");
    expect(takeOpenOnArrival("norte")).toBeNull();
  });
});
