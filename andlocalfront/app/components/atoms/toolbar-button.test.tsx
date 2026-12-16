import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ToolbarButton from "./toolbar-button";

describe("ToolbarButton", () => {
  it("es un botón de la barra que emite el clic", async () => {
    const onClick = vi.fn();
    render(<ToolbarButton className="mio" onClick={onClick}>crear cuenta</ToolbarButton>);
    const button = screen.getByRole("button", { name: "crear cuenta" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("button", "mio");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("sin clase propia solo lleva la suya", () => {
    render(<ToolbarButton>crear</ToolbarButton>);
    expect(screen.getByRole("button", { name: "crear" }).className.trim()).toBe("button");
  });
});
