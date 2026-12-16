import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select, TextArea, TextInput } from "./text-field";

describe("TextInput", () => {
  it("por defecto: con borde, esquinas de menú, alto regular y foco de marca", () => {
    render(<TextInput aria-label="Correo" />);
    const input = screen.getByRole("textbox", { name: "Correo" });
    expect(input).toHaveAttribute("data-surface", "outlined");
    expect(input).toHaveAttribute("data-shape", "menu");
    expect(input).toHaveAttribute("data-size", "regular");
    expect(input).toHaveAttribute("data-tone", "brand");
    expect(input).toHaveClass("field");
  });

  it("sin superficie (dentro de otro control) toma el alto automático", () => {
    render(<TextInput aria-label="Buscar" surface="bare" />);
    expect(screen.getByRole("textbox", { name: "Buscar" })).toHaveAttribute("data-size", "auto");
  });

  it("aplica lo que se le pide, conserva los atributos y emite lo escrito", async () => {
    const onChange = vi.fn();
    render(<TextInput aria-label="RUC" surface="filled" shape="pill" size="compact" tone="danger" className="mono" aria-invalid="true" onChange={onChange} />);
    const input = screen.getByRole("textbox", { name: "RUC" });
    expect(input).toHaveAttribute("data-surface", "filled");
    expect(input).toHaveAttribute("data-shape", "pill");
    expect(input).toHaveAttribute("data-size", "compact");
    expect(input).toHaveAttribute("data-tone", "danger");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveClass("field", "mono");
    await userEvent.type(input, "17");
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(input).toHaveValue("17");
  });
});

describe("TextArea", () => {
  it("por defecto toma el alto automático", () => {
    render(<TextArea aria-label="Motivo" />);
    const area = screen.getByRole("textbox", { name: "Motivo" });
    expect(area.tagName).toBe("TEXTAREA");
    expect(area).toHaveAttribute("data-size", "auto");
    expect(area).toHaveAttribute("data-surface", "outlined");
  });

  it("respeta el alto y el tono que se le piden", () => {
    render(<TextArea aria-label="Nota" size="regular" tone="amber" className="ancho" />);
    const area = screen.getByRole("textbox", { name: "Nota" });
    expect(area).toHaveAttribute("data-size", "regular");
    expect(area).toHaveAttribute("data-tone", "amber");
    expect(area).toHaveClass("field", "ancho");
  });
});

describe("Select", () => {
  it("por defecto alto regular; emite la opción elegida", async () => {
    const onChange = vi.fn();
    render(<Select aria-label="Banco" onChange={onChange}><option value="a">Pichincha</option><option value="b">Guayaquil</option></Select>);
    const select = screen.getByRole("combobox", { name: "Banco" });
    expect(select).toHaveAttribute("data-size", "regular");
    expect(select).toHaveClass("field");
    await userEvent.selectOptions(select, "b");
    expect(onChange).toHaveBeenCalledOnce();
    expect(select).toHaveValue("b");
  });

  it("aplica superficie, forma, alto y clase", () => {
    render(<Select aria-label="Tipo" surface="elevated" shape="control" size="button" className="mio"><option>x</option></Select>);
    const select = screen.getByRole("combobox", { name: "Tipo" });
    expect(select).toHaveAttribute("data-surface", "elevated");
    expect(select).toHaveAttribute("data-shape", "control");
    expect(select).toHaveAttribute("data-size", "button");
    expect(select).toHaveClass("field", "mio");
  });
});
