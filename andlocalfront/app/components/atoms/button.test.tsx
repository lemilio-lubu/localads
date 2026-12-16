import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Button from "./button";

describe("Button", () => {
  it("por defecto es un botón principal, regular y que no envía formularios", () => {
    render(<Button>recargar</Button>);
    const button = screen.getByRole("button", { name: "recargar" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("data-variant", "primary");
    expect(button).toHaveAttribute("data-size", "regular");
    expect(button).toHaveClass("button");
  });

  it("aplica variante, tamaño, tipo y la clase de la pantalla", () => {
    render(<Button variant="danger-soft" size="block" type="submit" className="mio">eliminar</Button>);
    const button = screen.getByRole("button", { name: "eliminar" });
    expect(button).toHaveAttribute("type", "submit");
    expect(button).toHaveAttribute("data-variant", "danger-soft");
    expect(button).toHaveAttribute("data-size", "block");
    expect(button).toHaveClass("button", "mio");
  });

  it("emite el clic y, deshabilitado, no", async () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>guardar</Button>);
    await userEvent.click(screen.getByRole("button", { name: "guardar" }));
    expect(onClick).toHaveBeenCalledOnce();
    rerender(<Button onClick={onClick} disabled>guardar</Button>);
    expect(screen.getByRole("button", { name: "guardar" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "guardar" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("pasa los atributos de accesibilidad al botón", () => {
    render(<Button aria-label="cerrar el aviso">×</Button>);
    expect(screen.getByRole("button", { name: "cerrar el aviso" })).toBeInTheDocument();
  });
});
