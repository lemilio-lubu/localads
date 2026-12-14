import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ToggleChip from "./toggle-chip";

describe("ToggleChip", () => {
  it("es un botón conmutable que anuncia si está pulsado", async () => {
    const onClick = vi.fn();
    const { rerender } = render(<ToggleChip pressed={false} onClick={onClick}>meta</ToggleChip>);
    const chip = screen.getByRole("button", { name: "meta" });
    expect(chip).toHaveAttribute("aria-pressed", "false");
    expect(chip).toHaveAttribute("data-indicator", "ring");
    expect(chip).toHaveAttribute("type", "button");
    await userEvent.click(chip);
    expect(onClick).toHaveBeenCalledOnce();
    rerender(<ToggleChip pressed onClick={onClick}>meta</ToggleChip>);
    expect(chip).toHaveAttribute("aria-pressed", "true");
  });

  it("aplica el indicador y la clase de la pantalla", () => {
    render(<ToggleChip pressed onClick={vi.fn()} indicator="fill" className="mio">google</ToggleChip>);
    const chip = screen.getByRole("button", { name: "google" });
    expect(chip).toHaveAttribute("data-indicator", "fill");
    expect(chip).toHaveClass("chip", "mio");
  });
});
