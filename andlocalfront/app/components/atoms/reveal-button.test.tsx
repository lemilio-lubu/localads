import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import RevealButton from "./reveal-button";

describe("RevealButton", () => {
  it("dice si muestra u oculta y a qué bloque controla", async () => {
    const onClick = vi.fn();
    const { rerender } = render(<RevealButton expanded={false} controls="detalle" label="ver los datos de Duarte" onClick={onClick} />);
    const button = screen.getByRole("button", { name: "ver los datos de Duarte" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-controls", "detalle");
    expect(button).toHaveAttribute("title", "ver datos");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<RevealButton expanded controls="detalle" label="ocultar los datos de Duarte" onClick={onClick} />);
    expect(screen.getByRole("button", { name: "ocultar los datos de Duarte" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button")).toHaveAttribute("title", "ocultar datos");
  });

  it("deshabilitado no responde", async () => {
    const onClick = vi.fn();
    render(<RevealButton expanded={false} controls="d" label="ver" disabled onClick={onClick} />);
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
});
