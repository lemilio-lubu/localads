import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import RowActionButton from "./row-action-button";

describe("RowActionButton", () => {
  it("es un botón que no envía formularios y emite el clic", async () => {
    const onClick = vi.fn();
    render(<RowActionButton onClick={onClick}>editar</RowActionButton>);
    const button = screen.getByRole("button", { name: "editar" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("deshabilitado no responde", async () => {
    const onClick = vi.fn();
    render(<RowActionButton disabled onClick={onClick}>activar</RowActionButton>);
    await userEvent.click(screen.getByRole("button", { name: "activar" }));
    expect(screen.getByRole("button", { name: "activar" })).toBeDisabled();
    expect(onClick).not.toHaveBeenCalled();
  });
});
