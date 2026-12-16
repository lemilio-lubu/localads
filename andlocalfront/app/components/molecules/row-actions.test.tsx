import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import RowActions from "./row-actions";

describe("RowActions", () => {
  it("agrupa las acciones de la fila con la clase de la pantalla", () => {
    const { container } = render(<RowActions className="mio"><button type="button">editar</button></RowActions>);
    expect(container.firstElementChild).toHaveClass("actions", "mio");
    expect(screen.getByRole("button", { name: "editar" })).toBeInTheDocument();
  });

  it("sin clase propia solo lleva la suya", () => {
    const { container } = render(<RowActions>x</RowActions>);
    expect(container.firstElementChild!.className.trim()).toBe("actions");
  });
});
