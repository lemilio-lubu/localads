import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BranchContext, type BranchSelection } from "../../lib/branch-selection";
import AccountTemplate from "./account-template";

/* El esqueleto del portal de cliente: marca, navegación, menú de perfil y el
   contenido. Con multicuenta, los enlaces conservan la sucursal elegida. */
const branches: BranchSelection["branches"] = [
  { clientId: "norte", accountId: "a1", accountType: "POSTPAGO", name: "Migo Norte", company: "Migo" },
  { clientId: "sur", accountId: "a2", accountType: "POSTPAGO", name: "Migo Sur", company: "Migo" },
];

describe("AccountTemplate: el portal de cliente", () => {
  it("prepago: la marca dice prepago y la navegación lleva a sus rutas", () => {
    render(<AccountTemplate accountType="prepago" activePage="recharge" userName="Ana" onLogout={vi.fn()}><p>contenido</p></AccountTemplate>);
    expect(screen.getByLabelText("AND Local Ads prepago")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Cuenta prepago" });
    expect(within(nav).getByRole("link", { name: "recargar" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "tus activos" })).toHaveAttribute("href", "/prepago/activos");
    expect(screen.getByText("contenido")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("data-content-align", "start");
  });

  it("pospago dice pospago; una empresa, empresa", () => {
    const { rerender } = render(<AccountTemplate accountType="flex" activePage="assets" onLogout={vi.fn()}><p /></AccountTemplate>);
    expect(screen.getByLabelText("AND Local Ads pospago")).toBeInTheDocument();
    rerender(<AccountTemplate accountType="flex" company activePage="assets" onLogout={vi.fn()}><p /></AccountTemplate>);
    expect(screen.getByLabelText("AND Local Ads empresa")).toBeInTheDocument();
  });

  it("ancho y centrado los elige la pantalla; las acciones de cabecera van arriba", () => {
    const { container } = render(<AccountTemplate accountType="flex" activePage="invoices" contentSize="wide" contentAlign="center" headerActions={<button type="button">campana</button>} onLogout={vi.fn()}><p /></AccountTemplate>);
    expect(screen.getByRole("main")).toHaveAttribute("data-content-align", "center");
    expect(container.querySelector(".workspace")).toHaveClass("wideWorkspace");
    expect(within(screen.getByRole("banner")).getByRole("button", { name: "campana" })).toBeInTheDocument();
  });

  it("el menú de perfil lleva a cómo pagar, a mi cuenta y cierra sesión", async () => {
    const onLogout = vi.fn();
    render(<AccountTemplate accountType="flex" activePage="assets" userName="Ana" onLogout={onLogout}><p /></AccountTemplate>);
    await userEvent.click(screen.getByRole("button", { name: /Ana/ }));
    expect(screen.getByRole("menuitem", { name: "cómo pagar" })).toHaveAttribute("href", "/flex/pagar");
    expect(screen.getByRole("menuitem", { name: "mi cuenta" })).toHaveAttribute("href", "/cuenta/perfil");
    await userEvent.click(screen.getByRole("menuitem", { name: "cerrar sesión" }));
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it("con una sucursal elegida, «cómo pagar» la conserva", async () => {
    render(<BranchContext.Provider value={{ branches, branch: branches[1]!, select: vi.fn() }}>
      <AccountTemplate accountType="flex" activePage="assets" userName="Ana" onLogout={vi.fn()}><p /></AccountTemplate>
    </BranchContext.Provider>);
    await userEvent.click(screen.getByRole("button", { name: /Ana/ }));
    expect(screen.getByRole("menuitem", { name: "cómo pagar" })).toHaveAttribute("href", "/flex/pagar?sucursal=sur");
  });
});
