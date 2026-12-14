import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FormError from "./form-error";

describe("FormError", () => {
  it("sin mensaje no ocupa sitio", () => {
    const { container } = render(<FormError message="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("un error sin referencia se anuncia como alerta, sin botón de copiar", () => {
    render(<FormError message="El RUC ya está registrado." />);
    const alert = screen.getByRole("alert");
    expect(alert.tagName).toBe("P");
    expect(alert).toHaveTextContent("El RUC ya está registrado.");
    expect(alert).toHaveClass("formError");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("un fallo del servidor separa el texto y su código de referencia", () => {
    render(<FormError message="No se pudo guardar. Código de referencia: 4fbfb81d" />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveClass("group");
    expect(alert.querySelector(".formError")).toHaveTextContent(/^No se pudo guardar\.$/);
    expect(screen.getByRole("button", { name: /4fbfb81d/ })).toBeInTheDocument();
    expect(screen.getByText(/código de referencia/)).toHaveClass("reference");
  });
});
