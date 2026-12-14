import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MetricCard from "./metric-card";

describe("MetricCard", () => {
  it("por defecto: etiqueta pequeña y valor en tono neutro, sin recorte", () => {
    const { container } = render(<MetricCard label="saldo">$ 120,00</MetricCard>);
    expect(container.firstElementChild).toHaveClass("card", "default");
    expect(container.firstElementChild).not.toHaveClass("small");
    expect(screen.getByText("saldo").tagName).toBe("SMALL");
    const value = screen.getByText("$ 120,00");
    expect(value.tagName).toBe("STRONG");
    expect(value).not.toHaveAttribute("class");
  });

  it("aplica tono, tamaño del valor, recorte y clase de la pantalla", () => {
    const { container } = render(<MetricCard label="correo" tone="danger" valueSize="small" truncate className="mio">ana@correo.com</MetricCard>);
    expect(container.firstElementChild).toHaveClass("card", "danger", "small", "mio");
    expect(screen.getByText("ana@correo.com")).toHaveClass("truncate");
  });

  it("tono de éxito", () => {
    const { container } = render(<MetricCard label="estado" tone="success">al día</MetricCard>);
    expect(container.firstElementChild).toHaveClass("success");
  });
});
