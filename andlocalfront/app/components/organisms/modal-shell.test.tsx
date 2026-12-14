import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ModalShell from "./modal-shell";

/* Organismo: el contrato de accesibilidad de todos los modales del producto
   (foco atrapado, Escape, foco devuelto, sin scroll detrás). */
function Modal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <ModalShell open={open} labelledBy="t" onClose={onClose}><h2 id="t">Detalle</h2><button type="button">primero</button><button type="button">último</button></ModalShell>;
}

describe("ModalShell", () => {
  it("cerrado no pinta nada", () => {
    render(<Modal open={false} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("abierto es un diálogo con nombre, bloquea el scroll y pone el foco en cerrar", () => {
    render(<Modal open onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Detalle" })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
    expect(screen.getByRole("button", { name: /cerrar/i })).toHaveFocus();
  });

  it("Escape y el botón de cerrar avisan de cerrar", async () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} />);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: /cerrar/i }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("el tabulador no sale del modal: del último vuelve al primero y al revés", async () => {
    render(<Modal open onClose={vi.fn()} />);
    screen.getByRole("button", { name: "último" }).focus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: /cerrar/i })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole("button", { name: "último" })).toHaveFocus();
  });

  it("al cerrarse devuelve el scroll y el foco a quien lo abrió", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { rerender } = render(<Modal open onClose={vi.fn()} />);
    rerender(<Modal open={false} onClose={vi.fn()} />);
    expect(document.body.style.overflow).toBe("");
    expect(opener).toHaveFocus();
    opener.remove();
  });
});
