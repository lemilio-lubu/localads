import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import SearchField from "./search-field";

describe("SearchField", () => {
  it("emite lo que se escribe, letra a letra", async () => {
    const onChange = vi.fn();
    function Controlled() {
      const [value, setValue] = useState("");
      return <SearchField value={value} onChange={(next) => { onChange(next); setValue(next); }} placeholder="buscar cliente" />;
    }
    render(<Controlled />);
    const input = screen.getByPlaceholderText("buscar cliente");
    await userEvent.type(input, "and");
    expect(onChange).toHaveBeenLastCalledWith("and");
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(input).toHaveValue("and");
  });

  it("el texto de ayuda va apagado por defecto y el input sin marco", () => {
    const { container } = render(<SearchField value="" onChange={vi.fn()} placeholder="buscar" />);
    expect(container.querySelector("label")).toHaveAttribute("data-placeholder", "muted");
    expect(screen.getByRole("textbox")).toHaveAttribute("data-surface", "bare");
  });

  it("aplica el tono del texto de ayuda y la clase de la pantalla", () => {
    const { container } = render(<SearchField value="x" onChange={vi.fn()} placeholder="buscar" placeholderTone="strong" className="mio" />);
    expect(container.querySelector("label")).toHaveAttribute("data-placeholder", "strong");
    expect(container.querySelector("label")).toHaveClass("search", "mio");
  });
});
