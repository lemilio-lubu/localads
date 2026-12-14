import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import RowOpener from "./row-opener";

describe("RowOpener", () => {
  it("es un solo botón con nombre que abre el detalle de la fila", async () => {
    const onClick = vi.fn();
    render(<RowOpener label="Abrir la transacción TX-1" onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Abrir la transacción TX-1" });
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    expect(button).toHaveAttribute("data-row-opener", "");
    expect(button).toHaveAttribute("type", "button");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("se activa con el teclado", async () => {
    const onClick = vi.fn();
    render(<RowOpener label="Abrir" onClick={onClick} />);
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Abrir" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledOnce();
  });
});
