import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import DateCell from "./date-cell";

/* La hora va en su propia línea para que no se pierda por elipsis. La zona es
   la de Guayaquil (vitest.config.mts). */
describe("DateCell", () => {
  it("muestra el día y la hora en dos líneas, con la etiqueta por defecto", () => {
    const { container } = render(<DateCell value="2026-09-18T17:05:00.000Z" />);
    expect(screen.getByText("fecha").tagName).toBe("STRONG");
    expect(screen.getByText("18/09/2026")).toBeInTheDocument();
    const clock = container.querySelector(".subtle")!;
    expect(clock.textContent!.replace(/\s/g, " ")).toMatch(/^12:05 p\. ?m\.$/);
    expect(container.firstElementChild).toHaveClass("cell");
  });

  it("usa la etiqueta que se le pasa", () => {
    render(<DateCell value="2026-09-18T17:05:00.000Z" label="emitida" />);
    expect(screen.getByText("emitida")).toBeInTheDocument();
  });
});
