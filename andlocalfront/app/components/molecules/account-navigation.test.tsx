import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BranchContext, type BranchSelection } from "../../lib/branch-selection";
import AccountNavigation from "./account-navigation";

/* La sucursal elegida viaja en la dirección (?sucursal=): la navegación la
   conserva solo si hay más de una. */
type Branch = BranchSelection["branches"][number];
const branch = (clientId: string) => ({ clientId }) as Branch;
function selection(branches: Branch[], chosen: Branch | null): BranchSelection {
  return { branches, branch: chosen, select: () => undefined };
}

describe("AccountNavigation", () => {
  it("prepago: tres enlaces del portal y marca la página actual", () => {
    render(<AccountNavigation accountType="prepago" activePage="recharge" />);
    const nav = screen.getByRole("navigation", { name: "Cuenta prepago" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "tus activos" })).toHaveAttribute("href", "/prepago/activos");
    const current = screen.getByRole("link", { name: "recargar" });
    expect(current).toHaveAttribute("href", "/prepago");
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current).toHaveClass("active");
    expect(screen.getByRole("link", { name: "tus facturas" })).toHaveAttribute("href", "/prepago/facturas");
    expect(screen.getByRole("link", { name: "tus activos" })).not.toHaveAttribute("aria-current");
  });

  it("flex se nombra pospago y marca activos o facturas", () => {
    const { rerender } = render(<AccountNavigation accountType="flex" activePage="assets" />);
    expect(screen.getByRole("navigation", { name: "Cuenta pospago" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "tus activos" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "tus activos" })).toHaveAttribute("href", "/flex/activos");
    rerender(<AccountNavigation accountType="flex" activePage="invoices" />);
    expect(screen.getByRole("link", { name: "tus facturas" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "tus activos" })).not.toHaveClass("active");
  });

  it("en la página de pago ningún enlace queda marcado", () => {
    render(<AccountNavigation accountType="flex" activePage="payment" />);
    expect(screen.getAllByRole("link").filter((link) => link.hasAttribute("aria-current"))).toHaveLength(0);
  });

  it("con varias sucursales y una elegida, los enlaces la conservan", () => {
    const sur = branch("c-sur");
    render(<BranchContext.Provider value={selection([sur, branch("c-norte")], sur)}><AccountNavigation accountType="prepago" activePage="recharge" /></BranchContext.Provider>);
    expect(screen.getByRole("link", { name: "tus facturas" })).toHaveAttribute("href", "/prepago/facturas?sucursal=c-sur");
  });

  it("con una sola sucursal, los enlaces van sin parámetro", () => {
    const only = branch("c-1");
    render(<BranchContext.Provider value={selection([only], only)}><AccountNavigation accountType="prepago" activePage="recharge" /></BranchContext.Provider>);
    expect(screen.getByRole("link", { name: "tus facturas" })).toHaveAttribute("href", "/prepago/facturas");
  });
});
