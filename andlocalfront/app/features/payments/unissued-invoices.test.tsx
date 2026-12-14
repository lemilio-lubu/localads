import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { retryInvoice, type InvoiceRetryResult, type UnissuedInvoice } from "../../lib/admin-invoices-api";
import UnissuedInvoices, { TransactionInvoiceIssue, UnissuedInvoiceIssue } from "./unissued-invoices";

/* Las facturas que no han salido y su reintento. La API del reintento se
   sustituye; cada resultado posible se traduce para quien no ve los logs. */
vi.mock("../../lib/admin-invoices-api", () => ({ retryInvoice: vi.fn() }));

beforeEach(() => { vi.mocked(retryInvoice).mockReset(); });

const checkedAt = new Date("2026-12-13T15:00:00.000Z");
function unissued(overrides: Partial<UnissuedInvoice> = {}): UnissuedInvoice {
  return { invoiceId: "i1", invoiceNumber: "001-001-000000001", paymentCode: "TX-1", clientName: "Migo Norte", totalAmount: "59.51", fiscalNumber: null, reason: "RUC del cliente no válido", attempts: 3, nextAttemptAt: "2026-12-13T15:05:00.000Z", state: "FAILING", createdAt: "2026-12-13T10:00:00.000Z", pendingHours: 5, ...overrides };
}
const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ");

function issue(invoice: UnissuedInvoice, props: Partial<Parameters<typeof UnissuedInvoiceIssue>[0]> = {}) {
  const onChanged = vi.fn();
  const onSettled = vi.fn();
  render(<UnissuedInvoiceIssue invoice={invoice} checkedAt={checkedAt} onChanged={onChanged} onSettled={onSettled} {...props} />);
  return { onChanged, onSettled };
}

describe("UnissuedInvoiceIssue: una factura que no ha salido", () => {
  it("fallando: de quién es, el motivo, cuántos intentos y cuándo el próximo", () => {
    issue(unissued());
    expect(screen.getByText("Migo Norte")).toBeInTheDocument();
    expect(plain(screen.getByText(/TX-1 ·/).textContent)).toBe("TX-1 · US$ 59,51");
    expect(screen.getByText("RUC del cliente no válido")).toBeInTheDocument();
    expect(screen.getByText("intento 3 · próximo intento en 5 min · pendiente hace 5 h")).toBeInTheDocument();
    expect(screen.getByRole("article")).toHaveAttribute("data-state", "FAILING");
  });

  it("sin código de pago, solo el importe", () => {
    issue(unissued({ paymentCode: null }));
    expect(plain(screen.getByText(/US\$/).textContent)).toBe("US$ 59,51");
  });

  it.each([
    [{ nextAttemptAt: null }, "próximo intento en menos de un minuto"],
    [{ nextAttemptAt: "2026-12-13T15:00:30.000Z" }, "próximo intento en menos de un minuto"],
    [{ pendingHours: 0.5 }, "pendiente hace menos de una hora"],
    [{ pendingHours: 47 }, "pendiente hace 47 h"],
    [{ pendingHours: 75 }, "pendiente hace 3 días"],
  ])("los plazos se dicen en palabras (%o)", (overrides, text) => {
    issue(unissued(overrides));
    expect(screen.getByText(new RegExp(text))).toBeInTheDocument();
  });

  it("esperando al SRI con número fiscal: no hay nada que reintentar", () => {
    issue(unissued({ state: "WAITING_SRI", fiscalNumber: "001-002-000000009" }));
    expect(screen.getByText("Enviada a Migo como 001-002-000000009. Falta la respuesta del SRI.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/intento/)).not.toBeInTheDocument();
  });

  it("esperando al SRI sin número fiscal", () => {
    issue(unissued({ state: "WAITING_SRI" }));
    expect(screen.getByText("Enviada a Migo. Falta la respuesta del SRI.")).toBeInTheDocument();
  });

  it("en cola", () => {
    issue(unissued({ state: "QUEUED" }));
    expect(screen.getByText("En cola: se envía en el siguiente intento.")).toBeInTheDocument();
  });

  it("dentro del detalle de una transacción no repite de quién es", () => {
    issue(unissued(), { showOwner: false });
    expect(screen.queryByText("Migo Norte")).not.toBeInTheDocument();
  });

  it("mientras reintenta, el botón lo dice y no se puede volver a pulsar", async () => {
    let finish: (value: InvoiceRetryResult) => void = () => undefined;
    vi.mocked(retryInvoice).mockReturnValue(new Promise((done) => { finish = done; }));
    issue(unissued());
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(retryInvoice).toHaveBeenCalledWith("i1");
    expect(screen.getByRole("button", { name: "Reintentando…" })).toBeDisabled();
    await act(async () => finish({ status: "IN_PROGRESS" }));
    expect(screen.getByRole("button", { name: "Reintentar ahora" })).toBeEnabled();
  });

  it.each([
    ["ALREADY_AUTHORIZED", "La factura ya estaba autorizada."],
    ["IN_PROGRESS", "Ya hay un intento en curso. Vuelve a mirar en un minuto."],
    ["MANUAL", "Esta factura se emite a mano, fuera del sistema."],
    ["DISABLED", "La facturación electrónica está desactivada."],
  ] as const)("si el reintento responde %s, lo dice y refresca la lista", async (status, text) => {
    vi.mocked(retryInvoice).mockResolvedValue({ status });
    const { onChanged, onSettled } = issue(unissued());
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(screen.getByRole("status")).toHaveTextContent(text);
    expect(screen.getByRole("status")).toHaveClass("outcome");
    expect(onChanged).toHaveBeenCalledOnce();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it.each([
    ["AUTHORIZED", "Factura emitida y autorizada por el SRI."],
    ["SUBMITTED", "Enviada a Migo. Falta la respuesta del SRI."],
  ] as const)("si sale (%s), se lo entrega a quien muestra la lista, que guarda el resultado", async (status, text) => {
    vi.mocked(retryInvoice).mockResolvedValue({ status });
    const invoice = unissued();
    const { onChanged, onSettled } = issue(invoice);
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(onSettled).toHaveBeenCalledWith(invoice, text);
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("si sale y nadie guarda el resultado, no falla", async () => {
    vi.mocked(retryInvoice).mockResolvedValue({ status: "AUTHORIZED" });
    render(<UnissuedInvoiceIssue invoice={unissued()} checkedAt={checkedAt} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("si vuelve a fallar, enseña el motivo nuevo", async () => {
    vi.mocked(retryInvoice).mockResolvedValue({ status: "FAILED", reason: "El SRI no responde" });
    const { onChanged } = issue(unissued());
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(screen.getByRole("alert")).toHaveTextContent("El SRI no responde");
    expect(screen.getByRole("alert")).toHaveClass("outcomeError");
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("un fallo sin motivo usa un texto genérico", async () => {
    vi.mocked(retryInvoice).mockResolvedValue({ status: "FAILED" });
    issue(unissued());
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo emitir la factura.");
  });

  it("si la petición falla, dice por qué y no refresca", async () => {
    vi.mocked(retryInvoice).mockRejectedValue(new Error("Sin permiso"));
    const { onChanged } = issue(unissued());
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Sin permiso");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("un error sin mensaje usa el texto por defecto", async () => {
    vi.mocked(retryInvoice).mockRejectedValue("raro");
    issue(unissued());
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(screen.getByRole("alert")).toHaveTextContent("No fue posible reintentar");
  });
});

describe("TransactionInvoiceIssue: la factura dentro del detalle", () => {
  it("si esa factura no está entre las que fallan, no pinta nada", () => {
    const { container } = render(<TransactionInvoiceIssue invoices={[unissued()]} invoiceId="otra" checkedAt={checkedAt} onChanged={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("enseña el fallo sin repetir de quién es y, al salir, lo que pasó", async () => {
    vi.mocked(retryInvoice).mockResolvedValue({ status: "SUBMITTED" });
    const onChanged = vi.fn();
    render(<TransactionInvoiceIssue invoices={[unissued()]} invoiceId="i1" checkedAt={checkedAt} onChanged={onChanged} />);
    expect(screen.queryByText("Migo Norte")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    expect(screen.getByRole("status")).toHaveTextContent("Enviada a Migo. Falta la respuesta del SRI.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledOnce();
  });
});

describe("UnissuedInvoices: el aviso y su panel", () => {
  function panel(invoices: UnissuedInvoice[]) {
    const onChanged = vi.fn();
    const view = render(<UnissuedInvoices invoices={invoices} checkedAt={checkedAt} onChanged={onChanged} />);
    return { ...view, onChanged };
  }

  it("mientras todo sale, no aparece", () => {
    const { container } = panel([unissued({ state: "WAITING_SRI" })]);
    expect(container).toBeEmptyDOMElement();
  });

  it("con una que falla, el aviso en singular; con dos, en plural", () => {
    const { rerender } = panel([unissued()]);
    expect(screen.getByRole("status")).toHaveTextContent("1 factura no se ha podido emitir");
    rerender(<UnissuedInvoices invoices={[unissued(), unissued({ invoiceId: "i2" })]} checkedAt={checkedAt} onChanged={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("2 facturas no se han podido emitir");
  });

  it("«ver por qué» refresca la lista y abre el panel con las que fallan y las que van en camino", async () => {
    const { onChanged } = panel([unissued(), unissued({ invoiceId: "i2", clientName: "Migo Sur", state: "QUEUED" })]);
    await userEvent.click(screen.getByRole("button", { name: "ver por qué" }));
    expect(onChanged).toHaveBeenCalledOnce();
    const modal = screen.getByRole("dialog", { name: "facturas sin emitir" });
    expect(within(modal).getByText("RUC del cliente no válido")).toBeInTheDocument();
    expect(within(modal).getByRole("heading", { name: "en camino" })).toBeInTheDocument();
    expect(within(modal).getByText("En cola: se envía en el siguiente intento.")).toBeInTheDocument();
  });

  it("sin ninguna en camino no hay apartado «en camino»", async () => {
    panel([unissued()]);
    await userEvent.click(screen.getByRole("button", { name: "ver por qué" }));
    expect(screen.queryByRole("heading", { name: "en camino" })).not.toBeInTheDocument();
  });

  it("si el reintento arregla la última, el panel sigue abierto con el resultado", async () => {
    vi.mocked(retryInvoice).mockResolvedValue({ status: "AUTHORIZED" });
    const invoice = unissued();
    const { rerender, onChanged } = panel([invoice]);
    await userEvent.click(screen.getByRole("button", { name: "ver por qué" }));
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    /* La pantalla vuelve a pedir la lista: ya no está entre las que fallan
       y sigue en ella como en camino, pero ya se dio por resuelta. */
    rerender(<UnissuedInvoices invoices={[{ ...invoice, state: "WAITING_SRI" }]} checkedAt={checkedAt} onChanged={onChanged} />);
    const modal = screen.getByRole("dialog", { name: "facturas sin emitir" });
    expect(within(modal).getByText("Factura emitida y autorizada por el SRI.")).toHaveAttribute("role", "status");
    expect(plain(within(modal).getByText(/TX-1 ·/).textContent)).toBe("TX-1 · US$ 59,51");
    expect(within(modal).getByText("No queda ninguna factura con fallo.")).toBeInTheDocument();
    expect(within(modal).queryByRole("heading", { name: "en camino" })).not.toBeInTheDocument();
  });

  it("un resultado sin código de pago enseña solo el importe; reintentar otra vez no lo duplica", async () => {
    vi.mocked(retryInvoice).mockResolvedValue({ status: "SUBMITTED" });
    panel([unissued({ paymentCode: null })]);
    await userEvent.click(screen.getByRole("button", { name: "ver por qué" }));
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    const modal = screen.getByRole("dialog", { name: "facturas sin emitir" });
    expect(within(modal).getAllByText("Enviada a Migo. Falta la respuesta del SRI.")).toHaveLength(1);
    expect(within(modal).getAllByText((_, element) => element?.tagName === "SPAN" && plain(element.textContent) === "US$ 59,51")).not.toHaveLength(0);
  });

  it("al cerrar, los resultados se olvidan y sin fallos el aviso desaparece", async () => {
    vi.mocked(retryInvoice).mockResolvedValue({ status: "AUTHORIZED" });
    const invoice = unissued();
    const { rerender, onChanged, container } = panel([invoice]);
    await userEvent.click(screen.getByRole("button", { name: "ver por qué" }));
    await userEvent.click(screen.getByRole("button", { name: "Reintentar ahora" }));
    rerender(<UnissuedInvoices invoices={[]} checkedAt={checkedAt} onChanged={onChanged} />);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
