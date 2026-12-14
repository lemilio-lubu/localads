import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { paymentGroup } from "../../../test/fixtures";
import InvoicePicker from "./invoice-picker";

/* Amplía invoice-picker.test.tsx con las ramas que le faltaban. Va en archivo
   aparte porque «reducir movimiento» lo lee motion una sola vez por módulo. */
beforeAll(() => {
  window.matchMedia = (query: string) => ({ matches: query.includes("reduce"), media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
});

describe("InvoicePicker: ramas que faltaban", () => {
  it("una tecla que no es Escape no cierra", async () => {
    const payment = paymentGroup();
    const onClose = vi.fn();
    render(<InvoicePicker open invoices={payment.invoices} recharges={payment.recharges} anchor={createRef()} onPick={vi.fn()} onClose={onClose} />);
    await userEvent.keyboard("a");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("avisa en plural de varias recargas sin factura", () => {
    const payment = paymentGroup();
    render(<InvoicePicker open invoices={payment.invoices.slice(0, 1)} recharges={payment.recharges} anchor={createRef()} onPick={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("2 recargas todavía sin factura: llegan al acreditarse.")).toBeInTheDocument();
  });

  it("con reducir movimiento aparece y se va sin animación", async () => {
    const payment = paymentGroup();
    const props = { invoices: payment.invoices, recharges: payment.recharges, anchor: createRef<HTMLElement>(), onPick: vi.fn(), onClose: vi.fn() };
    const { rerender } = render(<InvoicePicker open {...props} />);
    expect(screen.getByRole("dialog", { name: "Facturas de este pago" })).toBeInTheDocument();
    rerender(<InvoicePicker open={false} {...props} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
