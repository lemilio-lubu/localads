import { render, screen } from "@testing-library/react";
import { Mail } from "lucide-react";
import { describe, expect, it } from "vitest";
import FormField, { SelectChevron, fieldStyles } from "./form-field";

/* El control lo pone quien llama: aquí un input que usa lo que se le pasa. */
function field(props: { hint?: string; error?: string }) {
  return render(
    <FormField label="Correo" Icon={Mail} className="mio" {...props}>
      {({ id, describedBy, invalid }) => <input id={id} aria-describedby={describedBy} aria-invalid={invalid} />}
    </FormField>,
  );
}

describe("FormField", () => {
  it("la etiqueta nombra el control; sin ayuda ni error no hay mensaje", () => {
    const { container } = field({});
    const input = screen.getByRole("textbox", { name: "Correo" });
    expect(input).not.toHaveAttribute("aria-describedby");
    expect(input).toHaveAttribute("aria-invalid", "false");
    expect(container.querySelector("p")).toBeNull();
    expect(container.firstElementChild).toHaveAttribute("data-invalid", "false");
    expect(container.firstElementChild).toHaveClass("field", "mio");
  });

  it("la ayuda describe el control", () => {
    field({ hint: "Te escribiremos aquí" });
    const input = screen.getByRole("textbox", { name: "Correo" });
    expect(input).toHaveAccessibleDescription("Te escribiremos aquí");
    expect(screen.getByText("Te escribiremos aquí")).toHaveClass("fieldHint");
  });

  it("el error ocupa el sitio de la ayuda y marca el control como inválido", () => {
    const { container } = field({ hint: "Te escribiremos aquí", error: "Escribe un correo válido" });
    const input = screen.getByRole("textbox", { name: "Correo" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Escribe un correo válido");
    expect(screen.queryByText("Te escribiremos aquí")).toBeNull();
    expect(screen.getByText("Escribe un correo válido")).toHaveClass("fieldError");
    expect(container.firstElementChild).toHaveAttribute("data-invalid", "true");
  });
});

describe("SelectChevron", () => {
  it("es un icono decorativo con la clase del selector", () => {
    const { container } = render(<SelectChevron />);
    const icon = container.querySelector("svg")!;
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon).toHaveClass(fieldStyles.selectChevron);
  });
});
