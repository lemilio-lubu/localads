import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import TextButton from "./text-button";

describe("TextButton", () => {
  it("por defecto: letra caption, verde de marca, siempre subrayado y tipo button", () => {
    render(<TextButton>limpiar filtros</TextButton>);
    const button = screen.getByRole("button", { name: "limpiar filtros" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveAttribute("data-size", "caption");
    expect(button).toHaveAttribute("data-tone", "brand");
    expect(button).toHaveAttribute("data-underline", "always");
    expect(button).toHaveClass("button");
  });

  it("aplica las variantes, el tipo y la clase que se le piden y emite el clic", async () => {
    const onClick = vi.fn();
    render(<TextButton size="inherit" tone="inherit" underline="hover" type="submit" className="mio" onClick={onClick}>reintentar</TextButton>);
    const button = screen.getByRole("button", { name: "reintentar" });
    expect(button).toHaveAttribute("type", "submit");
    expect(button).toHaveAttribute("data-size", "inherit");
    expect(button).toHaveAttribute("data-tone", "inherit");
    expect(button).toHaveAttribute("data-underline", "hover");
    expect(button).toHaveClass("button", "mio");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
