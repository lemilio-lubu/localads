import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import ModalShell from "./modal-shell";

/* Amplía modal-shell.test.tsx con las ramas que le faltaban: el fondo que
   cierra, el tabulador en medio y «reducir movimiento». Va en archivo aparte
   porque motion lee la preferencia de movimiento una sola vez por módulo. */
beforeAll(() => {
  window.matchMedia = (query: string) => ({ matches: query.includes("reduce"), media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
});

function Modal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <ModalShell open={open} labelledBy="t" className="extra" onClose={onClose}><h2 id="t">Detalle</h2><button type="button">primero</button><button type="button">último</button></ModalShell>;
}

describe("ModalShell: ramas que faltaban", () => {
  it("pulsar el fondo cierra; pulsar dentro del panel no", () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} />);
    const panel = screen.getByRole("dialog", { name: "Detalle" });
    expect(panel).toHaveClass("panel", "extra");
    fireEvent.mouseDown(screen.getByRole("heading", { name: "Detalle" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(panel.parentElement!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("en medio del modal, el tabulador avanza normal", async () => {
    render(<Modal open onClose={vi.fn()} />);
    screen.getByRole("button", { name: "primero" }).focus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "último" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole("button", { name: "primero" })).toHaveFocus();
  });

  it("otras teclas no cierran", async () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} />);
    await userEvent.keyboard("a");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("con reducir movimiento abre y cierra sin animación", async () => {
    const { rerender } = render(<Modal open onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Detalle" })).toBeInTheDocument();
    rerender(<Modal open={false} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
