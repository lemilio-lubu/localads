import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { paymentGroup } from "../../../test/fixtures";
import { DownloadError } from "../../lib/auth-api";
import InvoicePicker from "./invoice-picker";

function setup(onDownload?: () => Promise<void>, invoiceCount = 3) {
  const payment = paymentGroup();
  const anchor = createRef<HTMLDivElement>();
  render(<div><div ref={anchor}><button type="button">facturas</button></div>
    <InvoicePicker open invoices={payment.invoices.slice(0, invoiceCount)} recharges={payment.recharges} anchor={anchor} onPick={vi.fn()} onClose={vi.fn()} onDownload={onDownload} /></div>);
}

const downloadButton = () => screen.getByRole("button", { name: /descargar todo|preparando|reintentar/ });

describe("InvoicePicker: descargar todo", () => {
  it("sin descarga posible no hay botón", () => {
    setup();
    expect(screen.queryByRole("button", { name: /descargar todo/ })).not.toBeInTheDocument();
  });

  it("dice qué trae el .zip, en plural y en singular, al final del menú", () => {
    setup(vi.fn());
    expect(downloadButton()).toHaveTextContent("descargar todo (.zip)3 facturas + resumen del pago");
    expect(screen.getAllByRole("button").at(-1)).toBe(downloadButton());
  });

  it("con una sola factura emitida lo dice en singular", () => {
    setup(vi.fn(), 1);
    expect(screen.getByText("1 factura de este pago")).toBeInTheDocument();
    expect(downloadButton()).toHaveTextContent("1 factura + resumen del pago");
  });

  it("mientras se prepara dice «preparando…» y no se puede pulsar otra vez", async () => {
    let finish!: () => void;
    const onDownload = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    setup(onDownload);
    await userEvent.click(downloadButton());
    expect(downloadButton()).toHaveTextContent("preparando…");
    expect(downloadButton()).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("preparando…")).toHaveAttribute("aria-live", "polite");
    await userEvent.click(downloadButton());
    expect(onDownload).toHaveBeenCalledOnce();
    await act(async () => finish());
    expect(downloadButton()).toHaveTextContent("descargar todo (.zip)");
    expect(downloadButton()).toHaveAttribute("aria-disabled", "false");
  });

  it("si falla, dice por qué bajo el botón y deja reintentar", async () => {
    const onDownload = vi.fn().mockRejectedValueOnce(new Error("Este pago todavía no tiene facturas emitidas")).mockResolvedValueOnce(undefined);
    setup(onDownload);
    await userEvent.click(downloadButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Este pago todavía no tiene facturas emitidas");
    expect(alert).toHaveClass("downloadError");
    expect(downloadButton()).toHaveTextContent("reintentar descarga");
    expect(downloadButton()).toHaveAccessibleDescription("Este pago todavía no tiene facturas emitidas");
    await userEvent.click(downloadButton());
    expect(onDownload).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(downloadButton()).toHaveTextContent("descargar todo (.zip)");
  });

  it("si aún no hay facturas que bajar lo dice como aviso, sin ofrecer reintentar", async () => {
    setup(vi.fn().mockRejectedValue(new DownloadError("Este pago todavía no tiene facturas emitidas", "PAYMENT_WITHOUT_INVOICES")));
    await userEvent.click(downloadButton());
    expect(await screen.findByRole("alert")).toHaveClass("downloadNotice");
    expect(downloadButton()).toHaveTextContent("descargar todo (.zip)");
  });

  it("un fallo sin mensaje usa el texto de siempre", async () => {
    setup(vi.fn().mockRejectedValue("caído"));
    await userEvent.click(downloadButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible preparar la descarga");
  });

  it("muestra el número del SRI cuando ya lo hay", () => {
    const payment = paymentGroup();
    const anchor = createRef<HTMLDivElement>();
    render(<div ref={anchor}><InvoicePicker open invoices={[{ ...payment.invoices[0]!, fiscalNumber: "001-001-000000431" }]} recharges={payment.recharges} anchor={anchor} onPick={vi.fn()} onClose={vi.fn()} /></div>);
    expect(screen.getByRole("button", { name: /Migo Norte/ })).toHaveTextContent("google, tiktok, meta · 001-001-000000431");
  });
});
