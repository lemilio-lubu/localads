import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import CheckMark from "./check-mark";

/* Solo dibujo: el estado se lee en data-checked y queda oculto al lector. */
describe("CheckMark", () => {
  it("sin marcar, no lleva data-checked y queda oculta al lector", () => {
    const { container } = render(<CheckMark checked={false} />);
    const mark = container.querySelector("svg")!;
    expect(mark).not.toHaveAttribute("data-checked");
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark).toHaveClass("mark");
  });

  it("marcada, lleva data-checked y la clase de quien la usa", () => {
    const { container } = render(<CheckMark checked className="extra" />);
    const mark = container.querySelector("svg")!;
    expect(mark).toHaveAttribute("data-checked", "true");
    expect(mark).toHaveClass("mark", "extra");
  });
});
