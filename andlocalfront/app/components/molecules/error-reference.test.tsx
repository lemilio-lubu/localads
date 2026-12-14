import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ErrorReference from "./error-reference";

describe("ErrorReference", () => {
  it("sin código no pinta nada", () => {
    const { container } = render(<ErrorReference reference={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("con código, lo muestra con su botón de copiar en monoespaciada", () => {
    const { container } = render(<ErrorReference reference="4fbfb81d" className="mio" />);
    expect(container.querySelector("p")).toHaveClass("reference", "mio");
    expect(container.querySelector("p")).toHaveTextContent(/^código de referencia 4fbfb81dcopiar$/);
    const copy = screen.getByRole("button", { name: /4fbfb81d/ });
    expect(copy).toHaveAttribute("data-tone", "strong");
    expect(copy).toHaveAttribute("data-size", "small");
    expect(copy).toHaveAttribute("data-mono", "true");
  });
});
