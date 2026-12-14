import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import Disclosure from "./disclosure";

/* <details> nativo: el estado abierto/cerrado es el atributo open. */
describe("Disclosure", () => {
  it("cerrado por defecto; al pulsar el resumen se abre y vuelve a cerrarse", async () => {
    const { container } = render(<Disclosure summary="ver el desglose">IVA 15 %</Disclosure>);
    const details = container.querySelector("details")!;
    expect(details).not.toHaveAttribute("open");
    expect(details).toHaveClass("disclosure");
    await userEvent.click(screen.getByText("ver el desglose"));
    expect(details).toHaveAttribute("open");
    await userEvent.click(screen.getByText("ver el desglose"));
    expect(details).not.toHaveAttribute("open");
  });

  it("puede empezar abierto, con las clases de la pantalla y el chevron decorativo", () => {
    const { container } = render(<Disclosure summary="detalle" defaultOpen className="mio" summaryClassName="resumen">contenido</Disclosure>);
    expect(container.querySelector("details")).toHaveAttribute("open");
    expect(container.querySelector("details")).toHaveClass("disclosure", "mio");
    const summary = container.querySelector("summary")!;
    expect(summary).toHaveClass("summary", "resumen");
    expect(summary.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("contenido")).toBeInTheDocument();
  });
});
