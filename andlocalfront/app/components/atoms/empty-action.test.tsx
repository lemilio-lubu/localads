import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import EmptyAction from "./empty-action";

describe("EmptyAction", () => {
  it("con href es un enlace a esa dirección", () => {
    render(<EmptyAction href="/prepago">hacer una recarga</EmptyAction>);
    const link = screen.getByRole("link", { name: "hacer una recarga" });
    expect(link).toHaveAttribute("href", "/prepago");
    expect(link).toHaveClass("action");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("con onClick es un botón que no envía formularios y avisa al pulsarlo", async () => {
    const onClick = vi.fn();
    render(<EmptyAction onClick={onClick}>limpiar filtros</EmptyAction>);
    const button = screen.getByRole("button", { name: "limpiar filtros" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("action");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
