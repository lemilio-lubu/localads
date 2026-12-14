import { render, screen } from "@testing-library/react";
import { Users } from "lucide-react";
import { describe, expect, it } from "vitest";
import FormHeader from "./form-header";

describe("FormHeader", () => {
  it("muestra la etiqueta, el título con su id y el subtítulo", () => {
    render(<FormHeader Icon={Users} eyebrow="cliente" title="Comercial Andina" subtitle="RUC 1790000000001" titleId="titulo" />);
    const heading = screen.getByRole("heading", { level: 2, name: "Comercial Andina" });
    expect(heading).toHaveAttribute("id", "titulo");
    expect(screen.getByText("cliente")).toHaveClass("eyebrow");
    expect(screen.getByText("RUC 1790000000001").tagName).toBe("P");
  });

  it("sin subtítulo no pinta el párrafo", () => {
    const { container } = render(<FormHeader Icon={Users} eyebrow="equipo" title="Nuevo gestor" titleId="t" />);
    expect(container.querySelector("p")).toBeNull();
  });
});
