import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import ProfileMenu from "./profile-menu";

/* El menú entra y sale con motion: al cerrar se espera a que termine la
   salida (waitFor) en vez de contar milisegundos. */

/* motion lee «prefers-reduced-motion» una sola vez por archivo y luego escucha
   sus cambios: se le da una consulta propia que la prueba puede cambiar. */
const reducedMotionQuery = { matches: false, media: "(prefers-reduced-motion)", listeners: [] as (() => void)[], addEventListener(_: string, listener: () => void) { this.listeners.push(listener); }, removeEventListener() {} };
const originalMatchMedia = window.matchMedia;
beforeAll(() => {
  window.matchMedia = ((query: string) => (query === "(prefers-reduced-motion)" ? reducedMotionQuery : originalMatchMedia(query))) as typeof window.matchMedia;
});
afterAll(() => { window.matchMedia = originalMatchMedia; });
function reducedMotion(matches: boolean) {
  reducedMotionQuery.matches = matches;
  reducedMotionQuery.listeners.forEach((listener) => listener());
}

afterEach(() => reducedMotion(false));

const links = [{ label: "mi cuenta", href: "/cuenta" }, { label: "ayuda", href: "/ayuda" }];

describe("ProfileMenu", () => {
  it("el botón dice quién es y que abre un menú, cerrado al empezar", () => {
    render(<ProfileMenu onLogout={vi.fn()} userName="Ana Pérez" role="gestor" />);
    const trigger = screen.getByRole("button", { name: /Ana Pérez/ });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("title", "Ana Pérez");
    expect(screen.getByText("gestor").tagName).toBe("SMALL");
    expect(trigger).toHaveTextContent("AP");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("sin nombre ni rol usa el texto por defecto y no pinta el rol", () => {
    const { container } = render(<ProfileMenu onLogout={vi.fn()} />);
    expect(screen.getByRole("button", { name: /user name/ })).toBeInTheDocument();
    expect(container.querySelector("small")).toBeNull();
    expect(container.firstElementChild).not.toHaveClass("compact");
    expect(container.firstElementChild).not.toHaveClass("dropUp");
  });

  it("compacto y hacia arriba, con la foto en el avatar", () => {
    const { container } = render(<ProfileMenu onLogout={vi.fn()} userName="Ana" avatarSrc="/ana.png" compact placement="up" />);
    expect(container.firstElementChild).toHaveClass("profileArea", "compact", "dropUp");
    expect(container.querySelector("img")).toHaveAttribute("src", "/ana.png");
  });

  it("al abrir muestra los enlaces y «cerrar sesión» como opciones del menú", async () => {
    render(<ProfileMenu onLogout={vi.fn()} userName="Ana" links={links} />);
    await userEvent.click(screen.getByRole("button", { name: /Ana/ }));
    expect(screen.getByRole("button", { name: /Ana/ })).toHaveAttribute("aria-expanded", "true");
    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["mi cuenta", "ayuda", "cerrar sesión"]);
    expect(screen.getByRole("menuitem", { name: "mi cuenta" })).toHaveAttribute("href", "/cuenta");
  });

  it("«cerrar sesión» avisa a quien lo usa", async () => {
    const onLogout = vi.fn();
    render(<ProfileMenu onLogout={onLogout} userName="Ana" />);
    await userEvent.click(screen.getByRole("button", { name: /Ana/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "cerrar sesión" }));
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it("elegir un enlace cierra el menú", async () => {
    /* jsdom no navega: se evita el aviso de «navegación no implementada». */
    const stop = (event: MouseEvent) => event.preventDefault();
    document.addEventListener("click", stop);
    render(<ProfileMenu onLogout={vi.fn()} userName="Ana" links={links} />);
    await userEvent.click(screen.getByRole("button", { name: /Ana/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "ayuda" }));
    expect(screen.getByRole("button", { name: /Ana/ })).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    document.removeEventListener("click", stop);
  });

  it("volver a pulsar el botón cierra el menú", async () => {
    render(<ProfileMenu onLogout={vi.fn()} userName="Ana" />);
    const trigger = screen.getByRole("button", { name: /Ana/ });
    await userEvent.click(trigger);
    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("con movimiento reducido el menú aparece y se va sin animación", async () => {
    reducedMotion(true);
    render(<ProfileMenu onLogout={vi.fn()} userName="Ana" />);
    const trigger = screen.getByRole("button", { name: /Ana/ });
    await userEvent.click(trigger);
    const menu = screen.getByRole("menu");
    expect(menu.style.transform).not.toContain("-4px");
    await userEvent.click(trigger);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
});
