import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AdminTemplate from "./admin-template";

function setup(pathname: string, role: "ADMIN" | "GESTOR" = "ADMIN") {
  const onLogout = vi.fn();
  render(<AdminTemplate pathname={pathname} role={role} userName="Ana" headerActions={<button type="button">campana</button>} onLogout={onLogout}><p>contenido</p></AdminTemplate>);
  return { onLogout };
}

describe("AdminTemplate: el portal interno", () => {
  it.each([
    ["/admin/transacciones", "Recargas"],
    ["/admin/verificaciones", "Verificaciones"],
    ["/admin/activaciones", "Activaciones de pauta"],
    ["/admin/equipo", "Equipo"],
    ["/admin/integraciones/meta", "Meta Ads"],
    ["/admin/seguridad", "Auditoría de seguridad"],
    ["/admin/ajustes", "Ajustes"],
    ["/admin/clientes", "Clientes"],
    ["/admin", "Clientes"],
  ])("en %s el título es «%s»", (pathname, title) => {
    setup(pathname);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  });

  it.each([
    ["/admin/clientes", "clientes"],
    ["/admin/transacciones", "recargas"],
    ["/admin/verificaciones", "verificaciones"],
    ["/admin/activaciones", "activaciones"],
    ["/admin/equipo", "equipo"],
    ["/admin/integraciones/meta", "meta ads"],
    ["/admin/ajustes", "ajustes"],
  ])("en %s solo el enlace «%s» va marcado", (pathname, active) => {
    setup(pathname);
    const links = within(screen.getByRole("navigation", { name: "Administración" })).getAllByRole("link");
    expect(links.filter((link) => link.classList.contains("active")).map((link) => link.textContent)).toEqual([active]);
  });

  it("admin: marca admin, ve equipo y la auditoría en su menú", async () => {
    setup("/admin/clientes");
    expect(screen.getByLabelText("AND Local Ads admin")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "equipo" })).toHaveAttribute("href", "/admin/equipo");
    await userEvent.click(screen.getByRole("button", { name: /Ana/ }));
    expect(screen.getByRole("menuitem", { name: "mi cuenta" })).toHaveAttribute("href", "/cuenta/perfil");
    expect(screen.getByRole("menuitem", { name: "auditoría de seguridad" })).toHaveAttribute("href", "/admin/seguridad");
  });

  it("gestor: marca gestor, sin equipo, meta ads ni auditoría", async () => {
    setup("/admin/clientes", "GESTOR");
    expect(screen.getByLabelText("AND Local Ads gestor")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "equipo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "meta ads" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Ana/ }));
    expect(screen.getByRole("menuitem", { name: "mi cuenta" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "auditoría de seguridad" })).not.toBeInTheDocument();
  });

  it("pinta el contenido y las acciones de cabecera; cerrar sesión avisa", async () => {
    const { onLogout } = setup("/admin/clientes");
    expect(screen.getByText("contenido")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "campana" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Ana/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "cerrar sesión" }));
    expect(onLogout).toHaveBeenCalledOnce();
  });
});
