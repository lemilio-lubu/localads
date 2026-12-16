import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import RowDetailLink from "./row-detail-link";

describe("RowDetailLink", () => {
  it("parece un enlace pero es un botón que anuncia que abre un diálogo", async () => {
    const onClick = vi.fn();
    render(<RowDetailLink className="detalle" onClick={onClick}>ver detalles</RowDetailLink>);
    const button = screen.getByRole("button", { name: "ver detalles" });
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("link", "detalle");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("deshabilitado no abre nada", async () => {
    const onClick = vi.fn();
    render(<RowDetailLink disabled onClick={onClick}>revisar</RowDetailLink>);
    await userEvent.click(screen.getByRole("button", { name: "revisar" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
