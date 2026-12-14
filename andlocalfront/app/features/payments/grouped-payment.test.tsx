import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPaymentAccount } from "../../lib/payment-account-api";
import { subscribeRealtime } from "../../lib/realtime-socket";
import { getMyPayablePayments, uploadGroupedPaymentReceipt, type PayablePayment } from "../../lib/recharges-api";
import GroupedPayment from "./grouped-payment";

/* Pagar juntas las recargas que se deben, con una sola transferencia. Se
   sustituyen los puertos (lo que se debe, la subida, la cuenta de cobro y el
   socket) y se fija la fecha para que «vence en N días» no dependa del día. */
vi.mock("../../lib/recharges-api", () => ({ getMyPayablePayments: vi.fn(), uploadGroupedPaymentReceipt: vi.fn() }));
vi.mock("../../lib/payment-account-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/payment-account-api")>()), getPaymentAccount: vi.fn() }));
vi.mock("../../lib/realtime-socket", () => ({ subscribeRealtime: vi.fn() }));

let realtime: (() => void) | null = null;
const stopRealtime = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T15:00:00.000Z"));
  realtime = null;
  vi.mocked(subscribeRealtime).mockReset().mockImplementation((_event, handler) => { realtime = handler as () => void; return stopRealtime; });
  vi.mocked(getMyPayablePayments).mockReset();
  vi.mocked(uploadGroupedPaymentReceipt).mockReset();
  vi.mocked(getPaymentAccount).mockReset().mockResolvedValue({ account: null, reference: null });
});
afterEach(() => vi.useRealTimers());

function payable(overrides: Partial<PayablePayment> = {}): PayablePayment {
  return { paymentId: "p1", transactionId: "t1", transactionCode: "REC-1", clientId: "norte", clientName: "Migo Norte", status: "IN_CREDIT", expectedAmount: 59.51, dueDate: "2026-12-20T15:00:00.000Z", createdAt: "2026-12-05T15:00:00.000Z", ...overrides };
}
const three = () => [
  payable({ paymentId: "p1", expectedAmount: 838.47, status: "OVERDUE", dueDate: "2026-12-10T15:00:00.000Z" }),
  payable({ paymentId: "p2", expectedAmount: 59.51, dueDate: null, createdAt: "2026-12-06T15:00:00.000Z" }),
  payable({ paymentId: "p3", clientId: "sur", clientName: "Migo Sur", expectedAmount: 103.15, createdAt: "2026-12-07T15:00:00.000Z" }),
];

async function setup(payments: PayablePayment[], props: { clientId?: string | null; refresh?: number } = {}) {
  vi.mocked(getMyPayablePayments).mockResolvedValue(payments);
  const onPaid = vi.fn();
  const view = render(<GroupedPayment clientId={props.clientId ?? null} refresh={props.refresh ?? 0} onPaid={onPaid} />);
  await act(async () => undefined);
  return { ...view, onPaid };
}

const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ");
const fileInput = () => document.querySelector<HTMLInputElement>("input[type=file]")!;
const dialog = () => screen.getByRole("dialog", { name: /Pagar recarga/ });

describe("GroupedPayment: el resumen de lo que se debe", () => {
  it("sin nada por pagar no aparece", async () => {
    const { container } = await setup([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("si la consulta falla, no aparece ni rompe la pantalla", async () => {
    vi.mocked(getMyPayablePayments).mockRejectedValue(new Error("caída"));
    const { container } = render(<GroupedPayment clientId={null} refresh={0} onPaid={vi.fn()} />);
    await act(async () => undefined);
    expect(container).toBeEmptyDOMElement();
  });

  it("con «Todas», pide lo de todas; con una sucursal, solo lo suyo", async () => {
    const { rerender } = await setup([payable()]);
    expect(getMyPayablePayments).toHaveBeenCalledWith(undefined);
    rerender(<GroupedPayment clientId="norte" refresh={0} onPaid={vi.fn()} />);
    await act(async () => undefined);
    expect(getMyPayablePayments).toHaveBeenLastCalledWith("norte");
  });

  it("una sola: se paga ella sola", async () => {
    await setup([payable()]);
    const summary = screen.getByRole("region", { name: /Tienes 1 recarga por pagar/ });
    expect(plain(summary.textContent)).toContain("Tienes 1 recarga por pagar · US$ 59,51");
    expect(summary).toHaveTextContent("Págala con una transferencia y sube su comprobante.");
    expect(within(summary).getByRole("button", { name: "pagar" })).toBeInTheDocument();
  });

  it("varias de varias sucursales: cuántas, de cuántas sucursales y el total en centavos", async () => {
    await setup(three());
    const summary = screen.getByRole("region", { name: /Tienes 3 recargas/ });
    expect(plain(summary.textContent)).toContain("Tienes 3 recargas por pagar en 2 sucursales · US$ 1.001,13");
    expect(summary).toHaveTextContent("Puedes pagarlas juntas con una sola transferencia.");
    expect(within(summary).getByRole("button", { name: "pagar juntas" })).toBeInTheDocument();
  });

  it("un cambio de verificación (socket) vuelve a pedir lo que se debe; al desmontar se da de baja", async () => {
    const { unmount } = await setup([payable()]);
    expect(subscribeRealtime).toHaveBeenCalledWith("verification:changed", expect.any(Function));
    vi.mocked(getMyPayablePayments).mockResolvedValue([]);
    await act(async () => realtime?.());
    expect(getMyPayablePayments).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    unmount();
    expect(stopRealtime).toHaveBeenCalled();
  });

  it("si la pantalla refresca, vuelve a pedir", async () => {
    const { rerender } = await setup([payable()]);
    rerender(<GroupedPayment clientId={null} refresh={1} onPaid={vi.fn()} />);
    await act(async () => undefined);
    expect(getMyPayablePayments).toHaveBeenCalledTimes(2);
  });
});

describe("GroupedPayment: la ventana para pagar", () => {
  it("cerrada al principio; «pagar juntas» la abre con todas elegidas", async () => {
    await setup(three());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    expect(dialog()).toHaveAccessibleName("Pagar recargas");
    expect(dialog()).toHaveTextContent("Elige qué recargas pagas, haz una sola transferencia por el total y sube su comprobante.");
    expect(screen.getByText("3 de 3 elegidas")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox").every((box) => (box as HTMLInputElement).checked)).toBe(true);
    expect(plain(screen.getByText("Total a transferir").nextElementSibling?.textContent)).toBe("US$ 1.001,13");
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("cada fila dice sucursal (si hay varias), fecha, vencimiento e importe", async () => {
    await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    const [first, second] = screen.getAllByRole("checkbox").map((box) => box.closest("label")!);
    expect(first).toHaveClass("withBranch");
    expect(plain(first!.textContent)).toBe("Migo Norterecarga del 05/12/2026venció hace 3 días · 10/12/2026US$ 838,47");
    expect(first!.querySelector(".due")).toHaveClass("overdue");
    expect(second).not.toHaveTextContent("vence");
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("de una sola sucursal, las filas no repiten su nombre y el vencimiento no va en rojo si no venció", async () => {
    await setup([payable(), payable({ paymentId: "p2" })]);
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    const first = screen.getAllByRole("checkbox")[0]!.closest("label")!;
    expect(first).not.toHaveClass("withBranch");
    expect(first).not.toHaveTextContent("Migo Norte");
    expect(first.querySelector(".due")).not.toHaveClass("overdue");
    expect(first).toHaveTextContent("vence en 7 días · 20/12/2026");
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("una sola: título en singular, sin contador ni «elegir todas»", async () => {
    await setup([payable()]);
    await userEvent.click(screen.getByRole("button", { name: "pagar" }));
    expect(dialog()).toHaveAccessibleName("Pagar recarga");
    expect(dialog()).toHaveTextContent("Haz una transferencia por el total y sube su comprobante.");
    expect(screen.queryByText(/elegidas/)).not.toBeInTheDocument();
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("quitar una recalcula el total; «quitar todas» y «elegir todas» alternan", async () => {
    await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    await userEvent.click(screen.getAllByRole("checkbox")[0]!);
    expect(screen.getByText("2 de 3 elegidas")).toBeInTheDocument();
    expect(plain(screen.getByText("Total a transferir").nextElementSibling?.textContent)).toBe("US$ 162,66");
    await userEvent.click(screen.getByRole("button", { name: "elegir todas" }));
    expect(screen.getByText("3 de 3 elegidas")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "quitar todas" }));
    expect(screen.getByText("0 de 3 elegidas")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("checkbox")[2]!);
    expect(screen.getByText("1 de 3 elegidas")).toBeInTheDocument();
  });

  it("sin ninguna elegida no hay datos de pago y no se puede subir", async () => {
    await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    await screen.findByText(/Aún no hay una cuenta de pago/);
    await userEvent.click(screen.getByRole("button", { name: "quitar todas" }));
    expect(screen.getByRole("button", { name: "Elige al menos una recarga" })).toBeDisabled();
    expect(screen.queryByText(/Aún no hay una cuenta de pago/)).not.toBeInTheDocument();
    fireEvent.change(fileInput(), { target: { files: [new File(["x"], "pago.png")] } });
    expect(uploadGroupedPaymentReceipt).not.toHaveBeenCalled();
  });

  it("la cuenta de cobro es la de la sucursal de la primera elegida", async () => {
    await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    await screen.findByText(/Aún no hay una cuenta de pago/);
    expect(getPaymentAccount).toHaveBeenLastCalledWith("norte");
    await userEvent.click(screen.getAllByRole("checkbox")[0]!);
    await userEvent.click(screen.getAllByRole("checkbox")[1]!);
    await screen.findByText(/Aún no hay una cuenta de pago/);
    expect(getPaymentAccount).toHaveBeenLastCalledWith("sur");
  });

  it("cerrar y volver a abrir empieza otra vez con todas elegidas", async () => {
    await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    await userEvent.click(screen.getAllByRole("checkbox")[0]!);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    expect(screen.getByText("3 de 3 elegidas")).toBeInTheDocument();
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });
});

describe("GroupedPayment: subir la transferencia", () => {
  it("el botón abre el selector de archivos", async () => {
    await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    const click = vi.spyOn(fileInput(), "click");
    await userEvent.click(screen.getByRole("button", { name: "Subir transferencia" }));
    expect(click).toHaveBeenCalledOnce();
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("sube el comprobante con los pagos elegidos, avisa con el código, cierra y vuelve a pedir", async () => {
    let finish: (value: { id: string; code: string; originalName: string; status: string }) => void = () => undefined;
    vi.mocked(uploadGroupedPaymentReceipt).mockReturnValue(new Promise((done) => { finish = done; }));
    const { onPaid } = await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    await userEvent.click(screen.getAllByRole("checkbox")[1]!);
    const file = new File(["x"], "pago.png", { type: "image/png" });
    fireEvent.change(fileInput(), { target: { files: [file] } });
    expect(uploadGroupedPaymentReceipt).toHaveBeenCalledWith(["p1", "p3"], file);
    expect(screen.getByRole("button", { name: "Cargando…" })).toBeDisabled();
    await act(async () => finish({ id: "rc1", code: "TX-77", originalName: "pago.png", status: "UPLOADED" }));
    expect(onPaid).toHaveBeenCalledWith("TX-77");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(getMyPayablePayments).toHaveBeenCalledTimes(2);
  });

  it("si la subida falla, se queda abierta con el motivo y limpia el selector", async () => {
    vi.mocked(uploadGroupedPaymentReceipt).mockRejectedValue(new Error("El archivo supera 5 MB"));
    const { onPaid } = await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    await act(async () => { fireEvent.change(fileInput(), { target: { files: [new File(["x"], "pago.png")] } }); });
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("El archivo supera 5 MB");
    expect(onPaid).not.toHaveBeenCalled();
    expect(fileInput().value).toBe("");
    expect(screen.getByRole("button", { name: "Subir transferencia" })).toBeEnabled();
  });

  it("un fallo sin mensaje usa el texto por defecto", async () => {
    vi.mocked(uploadGroupedPaymentReceipt).mockRejectedValue("raro");
    await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    await act(async () => { fireEvent.change(fileInput(), { target: { files: [new File(["x"], "pago.png")] } }); });
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("No fue posible cargar el comprobante");
  });

  it("si cancela el selector sin archivo, no sube nada", async () => {
    await setup(three());
    await userEvent.click(screen.getByRole("button", { name: "pagar juntas" }));
    fireEvent.change(fileInput(), { target: { files: [] } });
    expect(uploadGroupedPaymentReceipt).not.toHaveBeenCalled();
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });
});
