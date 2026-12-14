import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StatusPill from "./status-pill";

/* Átomo: se prueba solo, por lo que muestra y la variante que aplica. */
describe("StatusPill", () => {
  it("muestra el estado con el tono de éxito por defecto", () => {
    render(<StatusPill>Pagado</StatusPill>);
    expect(screen.getByText("Pagado")).toHaveClass("status", "success");
  });

  it("aplica el tono que se le pide", () => {
    render(<StatusPill tone="danger">Rechazado</StatusPill>);
    expect(screen.getByText("Rechazado")).toHaveClass("danger");
  });
});
