import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ListCell from "./list-cell";

describe("ListCell", () => {
  it("pone la etiqueta en negrita encima del dato", () => {
    const { container } = render(<ListCell label="monto"><span>$ 10,00</span></ListCell>);
    const cell = container.firstElementChild!;
    expect(cell).toHaveClass("cell");
    expect(cell.firstElementChild).toHaveTextContent("monto");
    expect(cell.firstElementChild!.tagName).toBe("STRONG");
    expect(screen.getByText("$ 10,00")).toBeInTheDocument();
  });

  it("añade la clase de la pantalla", () => {
    const { container } = render(<ListCell label="estado" className="amount">pagado</ListCell>);
    expect(container.firstElementChild).toHaveClass("cell", "amount");
  });
});
