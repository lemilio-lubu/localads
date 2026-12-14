import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import DocumentRing from "./document-ring";

/* Molécula: botón + anillo + pie. Se prueba como lo usa la persona: por su
   nombre accesible y lo que pasa al pulsarlo. */
describe("DocumentRing", () => {
  it("con algo que abrir, el anillo es verde y el botón responde", async () => {
    const onClick = vi.fn();
    render(<DocumentRing label="facturas" caption="Las 3 emitidas" onClick={onClick} expanded={false} />);
    const button = screen.getByRole("button", { name: /facturas/ });
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button.querySelector("img")).toHaveAttribute("src", "/figma/document-transfer.svg");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("sin nada que abrir, el anillo va gris, el botón deshabilitado y el pie explica por qué", () => {
    render(<DocumentRing label="facturas" caption="Llega al acreditar tu recarga" />);
    const button = screen.getByRole("button", { name: /facturas/ });
    expect(button).toBeDisabled();
    expect(button.querySelector("img")).toHaveAttribute("src", "/figma/document-invoice.svg");
    expect(screen.getByText("Llega al acreditar tu recarga")).toBeInTheDocument();
  });

  it("el pie recortado lleva el texto completo en el title", () => {
    render(<DocumentRing label="transf." caption="WhatsApp Image….jpeg" captionTitle="WhatsApp Image 2026-12-10.jpeg" onClick={vi.fn()} />);
    expect(screen.getByText("WhatsApp Image….jpeg")).toHaveAttribute("title", "WhatsApp Image 2026-12-10.jpeg");
  });
});
