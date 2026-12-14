import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { paymentGroup, recharge } from "../../../test/fixtures";
import InvoicePicker from "./invoice-picker";

function setup(overrides: { open?: boolean; recharges?: ReturnType<typeof recharge>[] } = {}) {
  const payment = paymentGroup(overrides.recharges ? { recharges: overrides.recharges } : {});
  const anchor = createRef<HTMLDivElement>();
  const onPick = vi.fn();
  const onClose = vi.fn();
  const view = render(<div><div ref={anchor}><button type="button">facturas</button></div><p>fuera</p>
    <InvoicePicker open={overrides.open ?? true} invoices={payment.invoices} recharges={payment.recharges} anchor={anchor} onPick={onPick} onClose={onClose} /></div>);
  return { ...view, payment, onPick, onClose };
}

describe("InvoicePicker: las facturas de un pago", () => {
  it("cerrado no pinta nada", () => {
    setup({ open: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("cada factura dice su sucursal, plataformas, número corto e importe", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Facturas de este pago" })).toBeInTheDocument();
    expect(screen.getByText("3 facturas de este pago")).toBeInTheDocument();
    const rows = screen.getAllByRole("button").filter((button) => button.closest("[role=dialog]"));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent(/Migo Norte/);
    expect(rows[0]).toHaveTextContent(/google, tiktok, meta · 001-001-000001/);
    expect(rows[0].textContent?.replace(/\s/g, " ")).toContain("US$ 838,47");
    expect(rows[2]).toHaveTextContent(/Migo Sur/);
  });

  it("al abrir, el foco va a la primera factura", () => {
    setup();
    expect(screen.getByRole("button", { name: /Migo Norte.*838/ })).toHaveFocus();
  });

  it("elegir una factura la entrega a quien abre el visor", async () => {
    const { onPick, payment } = setup();
    await userEvent.click(screen.getByRole("button", { name: /Migo Sur/ }));
    expect(onPick).toHaveBeenCalledWith(payment.invoices[2]);
  });

  it("pulsar fuera cierra; pulsar el círculo que lo abre no cuenta como fuera", async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByRole("button", { name: "facturas" }));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText("fuera"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("Escape cierra solo el menú y devuelve el foco al círculo", async () => {
    const outer = vi.fn();
    window.addEventListener("keydown", outer);
    const { onClose } = setup();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "facturas" })).toHaveFocus();
    window.removeEventListener("keydown", outer);
  });

  it("avisa de las recargas que aún no tienen factura", () => {
    const payment = paymentGroup();
    const anchor = createRef<HTMLDivElement>();
    render(<InvoicePicker open invoices={payment.invoices.slice(0, 2)} recharges={payment.recharges} anchor={anchor} onPick={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("1 recarga todavía sin factura: llega al acreditarse.")).toBeInTheDocument();
  });

  it("si no encuentra la recarga de una factura, la muestra igual sin importe", () => {
    const payment = paymentGroup();
    render(<InvoicePicker open invoices={[{ ...payment.invoices[0], transactionId: "otra" }]} recharges={payment.recharges} anchor={createRef()} onPick={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Factura.*001-001-000001/ })).not.toHaveTextContent("US$");
  });
});
