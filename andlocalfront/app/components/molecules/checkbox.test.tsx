import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Checkbox from "./checkbox";

describe("Checkbox", () => {
  it("es una casilla nativa con nombre que emite el nuevo valor", async () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange}>acepto los términos</Checkbox>);
    const box = screen.getByRole("checkbox", { name: "acepto los términos" });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("marcada, la marca se rellena y al pulsar emite false", async () => {
    const onChange = vi.fn();
    const { container } = render(<Checkbox checked onChange={onChange} className="mio">recordarme</Checkbox>);
    expect(screen.getByRole("checkbox", { name: "recordarme" })).toBeChecked();
    expect(container.querySelector("svg")).toHaveAttribute("data-checked", "true");
    expect(container.querySelector("label")).toHaveClass("checkbox", "mio");
    await userEvent.click(screen.getByText("recordarme"));
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it("se marca con la barra espaciadora", async () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange}>avisos</Checkbox>);
    await userEvent.tab();
    expect(screen.getByRole("checkbox", { name: "avisos" })).toHaveFocus();
    await userEvent.keyboard(" ");
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
