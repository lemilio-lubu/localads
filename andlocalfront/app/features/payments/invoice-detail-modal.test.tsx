import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAuthenticatedFile } from "../../lib/auth-api";
import { getPaymentAccount } from "../../lib/payment-account-api";
import { uploadPaymentReceipt, type ClientTransactionDetail, type TransactionDetail } from "../../lib/recharges-api";
import InvoiceDetailModal from "./invoice-detail-modal";

vi.mock("../../lib/recharges-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/recharges-api")>()), uploadPaymentReceipt: vi.fn() }));
vi.mock("../../lib/auth-api", async (original) => ({ DownloadError: (await original<typeof import("../../lib/auth-api")>()).DownloadError, fetchAuthenticatedFile: vi.fn() }));
vi.mock("../../lib/payment-account-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/payment-account-api")>()), getPaymentAccount: vi.fn() }));

beforeEach(() => {
  vi.mocked(uploadPaymentReceipt).mockReset();
  vi.mocked(fetchAuthenticatedFile).mockReset().mockResolvedValue(new Blob(["x"], { type: "application/pdf" }));
  vi.mocked(getPaymentAccount).mockReset().mockResolvedValue({ account: null, reference: null });
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:doc"), revokeObjectURL: vi.fn() });
});

function detail(overrides: Partial<TransactionDetail> = {}): TransactionDetail {
  return { id: "d1", pautaId: "p1", platform: "META", externalAccountId: null, requestedAmount: 50, isdAmount: 2.5, agencyFeeAmount: 5, vatBaseAmount: 57.5, vatAmount: 8.63, totalAmount: 66.13, effectiveRechargeAmount: null, status: "REQUESTED", effectiveRechargeDate: null, completedAt: null, ...overrides };
}

type Payment = NonNullable<ClientTransactionDetail["payment"]>;
function transaction(overrides: Partial<ClientTransactionDetail> = {}, payment: Partial<Payment> | null = {}): ClientTransactionDetail {
  return {
    id: "t1", code: "REC-1", clientId: "norte", accountId: "a1", accountTypeSnapshot: "PREPAGO", creditDaysSnapshot: null, rechargeStatus: "REQUESTED",
    pautaAmount: 50, isdAmount: 2.5, agencyFeeAmount: 5, vatBaseAmount: 57.5, vatAmount: 8.63, totalAmount: 66.13, isdRate: 0.05, agencyFeeRate: 0.1, vatRate: 0.15,
    completedAt: null, createdAt: "2026-12-10T15:00:00.000Z", details: [detail()],
    payment: payment === null ? null : { id: "pay1", status: "PENDING", expectedAmount: 66.13, confirmedAmount: null, dueDate: null, confirmedAt: null, createdAt: "2026-12-10T15:00:00.000Z", receipts: [], ...payment },
    verification: null, billedTo: null, invoice: null,
    ...overrides,
  };
}

const receipt = (id: string, code: string, createdAt: string) => ({ id, code, originalName: `${id}.png`, mimeType: "image/png", size: 1, url: "", status: "UPLOADED", createdAt });
const invoice = (overrides: Partial<NonNullable<ClientTransactionDetail["invoice"]>> = {}) => ({ id: "i1", invoiceNumber: "001-001-000000123-TX-1", status: "ISSUED", issuedAt: "2026-12-10T15:00:00.000Z", pautaSubtotal: 50, isdAmount: 2.5, agencyFeeAmount: 5, vatBaseAmount: 57.5, vatAmount: 8.63, totalAmount: 66.13, documentUrl: "/files/invoices/i1/content", fiscalNumber: null, ...overrides });

function setup(value: ClientTransactionDetail | null, props: Partial<Parameters<typeof InvoiceDetailModal>[0]> = {}) {
  const onClose = vi.fn();
  const onReceiptUploaded = vi.fn();
  const view = render(<InvoiceDetailModal transaction={value} onClose={onClose} onReceiptUploaded={onReceiptUploaded} {...props} />);
  return { ...view, onClose, onReceiptUploaded };
}

const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ");
const field = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;
const invoiceRing = () => screen.getByRole("button", { name: /^factura/ });
const receiptRing = () => screen.getByRole("button", { name: /^transf\./ });
const fileInput = () => document.querySelector<HTMLInputElement>("input[type=file]")!;

describe("InvoiceDetailModal: el resumen de la recarga", () => {
  it("sin transacción no hay diálogo", () => {
    setup(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("prepago sin pagar: tipo, código «por pagar», estados, importes y resumen financiero", async () => {
    setup(transaction(), { subtitle: "Migo Norte" });
    expect(screen.getByRole("dialog", { name: "Detalle de transacción" })).toBeInTheDocument();
    expect(screen.getByText("Migo Norte")).toBeInTheDocument();
    expect(screen.getByText("prepago")).toBeInTheDocument();
    expect(field("Código")).toHaveTextContent("por pagar");
    expect(field("Código")).not.toHaveTextContent("recarga REC-1");
    expect(field("Fecha")).toHaveTextContent("10/12/2026, 10:00");
    expect(field("Estado de recarga")).toHaveTextContent("Solicitada");
    expect(field("Estado de pago")).toHaveTextContent("Pendiente");
    expect(plain(field("Inversión").textContent)).toBe("US$ 50,00");
    expect(plain(field("Total").textContent)).toBe("US$ 66,13");
    expect(screen.queryByText("Vencimiento")).not.toBeInTheDocument();
    expect(plain(screen.getByText(/^ISD:/).textContent)).toBe("ISD: US$ 2,50");
    expect(plain(screen.getByText(/^Comisión:/).textContent)).toBe("Comisión: US$ 5,00");
    expect(plain(screen.getByText(/^IVA:/).textContent)).toBe("IVA: US$ 8,63");
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("dice a quién se facturó, para el cliente y para el equipo; sin copia no muestra el bloque", () => {
    const billedTo = { name: "Andes Trading S.A.", idType: "RUC" as const, idNumber: "1792233445001", email: "pagos@andes.ec", address: null, phone: null, branch: null, otherData: true };
    const { rerender } = setup(transaction({ billedTo }));
    expect(screen.getByRole("region", { name: "Facturado a" })).toHaveTextContent("Andes Trading S.A.otros datosRUC 1792233445001 · pagos@andes.ec");
    rerender(<InvoiceDetailModal transaction={transaction({ billedTo })} onClose={vi.fn()} audience="team" />);
    expect(screen.getByRole("region", { name: "Facturado a" })).toHaveTextContent("otros datos");
    rerender(<InvoiceDetailModal transaction={transaction()} onClose={vi.fn()} />);
    expect(screen.queryByRole("region", { name: "Facturado a" })).not.toBeInTheDocument();
  });

  it("pospago con vencimiento lo dice", async () => {
    setup(transaction({ accountTypeSnapshot: "POSTPAGO", rechargeStatus: "APPROVED" }, { status: "IN_CREDIT", dueDate: "2027-01-09T15:00:00.000Z" }));
    expect(screen.getByText("pospago")).toBeInTheDocument();
    expect(field("Vencimiento")).toHaveTextContent("09/01/2027, 10:00");
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("sin pago: estado «Sin pago» y nada que subir", () => {
    setup(transaction({}, null));
    expect(field("Estado de pago")).toHaveTextContent("Sin pago");
    expect(screen.queryByRole("button", { name: /transferencia/ })).not.toBeInTheDocument();
    expect(screen.queryByText("datos para pagar")).not.toBeInTheDocument();
  });

  it("Escape avisa de cerrar", async () => {
    const { onClose } = setup(transaction({}, { status: "PAID" }));
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("InvoiceDetailModal: el avance para el cliente", () => {
  it("prepago: cuatro pasos, el actual marcado, y qué pasa ahora", () => {
    setup(transaction({ details: [detail(), detail({ id: "d2", platform: "GOOGLE" })] }, { status: "PAID" }));
    const progress = screen.getByRole("region", { name: "Avance de la recarga" });
    const steps = within(progress).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual(["Pago en revisión", "Aprobada", "Acreditando", "Completada"]);
    expect(steps[0]).toHaveAttribute("aria-current", "step");
    expect(steps[1]).toHaveAttribute("data-reached", "false");
    expect(progress).toHaveTextContent("Estamos verificando tu pago. Al confirmarlo, aprobamos la recarga y la acreditamos en Meta y Google.");
  });

  it("pospago: tres pasos; completada con factura lo dice", () => {
    setup(transaction({ accountTypeSnapshot: "POSTPAGO", rechargeStatus: "COMPLETED", invoice: invoice() }, { status: "PAID" }));
    const progress = screen.getByRole("region", { name: "Avance de la recarga" });
    const steps = within(progress).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    expect(steps[2]).toHaveAttribute("aria-current", "step");
    expect(progress).toHaveTextContent("Recarga acreditada en Meta. Tu factura ya está disponible.");
  });

  it("rechazada: sin pasos, solo el mensaje", () => {
    setup(transaction({ rechargeStatus: "REJECTED" }, { status: "PAID" }));
    const progress = screen.getByRole("region", { name: "Avance de la recarga" });
    expect(within(progress).queryByRole("list")).not.toBeInTheDocument();
    expect(progress).toHaveTextContent("Esta recarga fue rechazada y no se acreditó en ninguna plataforma.");
  });

  it("con un estado que no conoce, no enseña avance", () => {
    setup(transaction({ rechargeStatus: "RARO" }, { status: "PAID" }));
    expect(screen.queryByRole("region", { name: "Avance de la recarga" })).not.toBeInTheDocument();
  });

  it("el equipo no ve el avance escrito para el cliente, pero sí el código de la recarga", () => {
    setup(transaction({}, { status: "PAID" }), { audience: "team" });
    expect(screen.queryByRole("region", { name: "Avance de la recarga" })).not.toBeInTheDocument();
    expect(screen.getByText("recarga REC-1")).toHaveAttribute("title", "REC-1");
  });
});

describe("InvoiceDetailModal: la verificación del pago", () => {
  const verification = { status: "EN_REVISION", reviewReason: "Monto distinto", updatedAt: "2026-12-11T15:00:00.000Z" };

  it("el cliente lee qué significa, el motivo y cuándo cambió", () => {
    setup(transaction({ accountTypeSnapshot: "POSTPAGO", rechargeStatus: "APPROVED", verification }, { status: "UNDER_REVIEW" }));
    const section = screen.getByRole("region", { name: "Verificación de tu pago" });
    expect(section).toHaveTextContent("En revisión");
    expect(section).toHaveTextContent("Recibimos tu transferencia y la estamos validando. Tu recarga sigue su curso.");
    expect(section).toHaveTextContent("Motivo de revisiónMonto distinto");
    expect(section).toHaveTextContent("Actualizado 11/12/2026, 10:00");
  });

  it("el equipo ve el estado sin textos para el cliente; sin motivo no hay línea de motivo", () => {
    setup(transaction({ verification: { ...verification, reviewReason: null } }, { status: "UNDER_REVIEW" }), { audience: "team" });
    const section = screen.getByRole("region", { name: "Estado de verificación" });
    expect(section).not.toHaveTextContent("Recibimos tu transferencia");
    expect(section).not.toHaveTextContent("Motivo de revisión");
  });

  it("con un estado sin mensaje, el cliente solo ve la etiqueta", () => {
    setup(transaction({ verification: { ...verification, status: "OTRO", reviewReason: null } }, { status: "UNDER_REVIEW" }));
    const section = screen.getByRole("region", { name: "Verificación de tu pago" });
    expect(section.querySelectorAll("p")).toHaveLength(0);
  });
});

describe("InvoiceDetailModal: los documentos", () => {
  it("la factura emitida se abre en el visor con su número", async () => {
    setup(transaction({ invoice: invoice() }, { status: "PAID" }));
    expect(screen.getByText("001-001-000000123…")).toHaveAttribute("title", "001-001-000000123-TX-1");
    await userEvent.click(invoiceRing());
    expect(await screen.findByRole("dialog", { name: "Visor de factura 001-001-000000123-TX-1" })).toBeInTheDocument();
    expect(fetchAuthenticatedFile).toHaveBeenCalledWith("/api/v1/files/invoices/i1/content");
    await userEvent.click(screen.getByRole("button", { name: "Cerrar visor" }));
    expect(screen.queryByRole("dialog", { name: /Visor/ })).not.toBeInTheDocument();
  });

  it.each([
    [{ rechargeStatus: "APPROVED", invoice: null }, "Llega al acreditar tu recarga"],
    [{ rechargeStatus: "COMPLETED", invoice: invoice({ documentUrl: null }) }, "Autorizando factura"],
    [{ rechargeStatus: "COMPLETED", invoice: invoice({ documentUrl: null, status: "MANUAL", fiscalNumber: "001-002-9" }) }, "Factura 001-002-9, la envía AND"],
  ])("sin documento, el cliente lee por qué (%#)", (overrides, caption) => {
    setup(transaction(overrides, { status: "PAID" }));
    expect(invoiceRing()).toBeDisabled();
    expect(screen.getByText(caption)).toBeInTheDocument();
  });

  it.each([
    [null, "Se emite al completar"],
    [invoice({ documentUrl: null }), "Pendiente de autorización"],
    [invoice({ documentUrl: null, status: "MANUAL", fiscalNumber: "001-002-9" }), "Facturada a mano · 001-002-9"],
    [invoice({ documentUrl: null, status: "MANUAL", fiscalNumber: null }), "Facturada a mano por AND"],
  ])("sin documento, el equipo lee el estado de la factura (%#)", (value, caption) => {
    setup(transaction({ invoice: value }, { status: "PAID" }), { audience: "team" });
    expect(invoiceRing()).toBeDisabled();
    expect(screen.getByText(caption)).toBeInTheDocument();
  });

  it("el código es el del comprobante más reciente y ese es el que se abre", async () => {
    setup(transaction({}, { status: "PAID", receipts: [receipt("viejo", "TX-1", "2026-12-09T15:00:00.000Z"), receipt("nuevo", "TX-2", "2026-12-10T15:00:00.000Z")] }));
    expect(within(field("Código")).getByRole("button", { name: /TX-2/ })).toBeInTheDocument();
    expect(screen.getByText("nuevo.png")).toBeInTheDocument();
    await userEvent.click(receiptRing());
    expect(await screen.findByRole("dialog", { name: "Visor de nuevo.png" })).toBeInTheDocument();
    expect(fetchAuthenticatedFile).toHaveBeenCalledWith("/api/v1/files/receipts/nuevo/content");
  });

  it("sin comprobante: «Sin comprobante» y nada que abrir", () => {
    setup(transaction({}, { status: "PAID" }));
    expect(receiptRing()).toBeDisabled();
    expect(screen.getByText("Sin comprobante")).toBeInTheDocument();
  });
});

describe("InvoiceDetailModal: subir la transferencia", () => {
  it.each(["IN_CREDIT", "OVERDUE", "REJECTED", "PENDING"])("con el pago %s se puede subir y se ven los datos para pagar", async (status) => {
    setup(transaction({}, { status, expectedAmount: 66.13 }));
    expect(screen.getByRole("button", { name: "Subir transferencia" })).toBeEnabled();
    expect(screen.getByText("datos para pagar").closest("details")).toHaveAttribute("open");
    await screen.findByText(/Aún no hay una cuenta de pago/);
    expect(getPaymentAccount).toHaveBeenCalledWith("norte");
  });

  it("con el pago ya pagado o en revisión no se sube nada", () => {
    setup(transaction({}, { status: "PAID" }));
    expect(screen.queryByRole("button", { name: /transferencia/ })).not.toBeInTheDocument();
    expect(screen.queryByText("datos para pagar")).not.toBeInTheDocument();
  });

  it("el equipo, que solo consulta, no ve el botón aunque el pago lo admita", () => {
    setup(transaction({}, { status: "PENDING" }), { allowReceiptUpload: false });
    expect(screen.queryByRole("button", { name: /transferencia/ })).not.toBeInTheDocument();
  });

  it("si ya hay comprobante (pago rechazado), el botón dice reemplazar", async () => {
    setup(transaction({}, { status: "REJECTED", receipts: [receipt("rc1", "TX-1", "2026-12-10T15:00:00.000Z")] }));
    expect(screen.getByRole("button", { name: "Reemplazar transferencia" })).toBeInTheDocument();
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("el botón abre el selector de archivos", async () => {
    setup(transaction());
    const click = vi.spyOn(fileInput(), "click");
    await userEvent.click(screen.getByRole("button", { name: "Subir transferencia" }));
    expect(click).toHaveBeenCalledOnce();
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });

  it("al elegir el archivo lo sube al pago, avisa con el código nuevo y limpia el selector", async () => {
    let finish: (value: { id: string; code: string; originalName: string; status: string }) => void = () => undefined;
    vi.mocked(uploadPaymentReceipt).mockReturnValue(new Promise((done) => { finish = done; }));
    const { onReceiptUploaded } = setup(transaction());
    const file = new File(["x"], "pago.png", { type: "image/png" });
    fireEvent.change(fileInput(), { target: { files: [file] } });
    expect(uploadPaymentReceipt).toHaveBeenCalledWith("pay1", file);
    expect(screen.getByRole("button", { name: "Cargando…" })).toBeDisabled();
    await act(async () => finish({ id: "rc9", code: "TX-9", originalName: "pago.png", status: "UPLOADED" }));
    expect(onReceiptUploaded).toHaveBeenCalledWith("TX-9");
    expect(screen.getByRole("button", { name: "Subir transferencia" })).toBeEnabled();
    expect(fileInput().value).toBe("");
  });

  it("sin quien escuche la subida, no falla", async () => {
    vi.mocked(uploadPaymentReceipt).mockResolvedValue({ id: "rc9", code: "TX-9", originalName: "pago.png", status: "UPLOADED" });
    render(<InvoiceDetailModal transaction={transaction()} onClose={vi.fn()} />);
    await act(async () => { fireEvent.change(fileInput(), { target: { files: [new File(["x"], "pago.png")] } }); });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("si la subida falla, enseña el motivo", async () => {
    vi.mocked(uploadPaymentReceipt).mockRejectedValue(new Error("El archivo supera 5 MB"));
    const { onReceiptUploaded } = setup(transaction());
    await act(async () => { fireEvent.change(fileInput(), { target: { files: [new File(["x"], "grande.png")] } }); });
    expect(screen.getByText("El archivo supera 5 MB")).toHaveAttribute("role", "alert");
    expect(onReceiptUploaded).not.toHaveBeenCalled();
  });

  it("un fallo sin mensaje usa el texto por defecto", async () => {
    vi.mocked(uploadPaymentReceipt).mockRejectedValue("raro");
    setup(transaction());
    await act(async () => { fireEvent.change(fileInput(), { target: { files: [new File(["x"], "a.png")] } }); });
    expect(screen.getByText("No fue posible cargar el comprobante")).toBeInTheDocument();
  });

  it("si cancela el selector sin archivo, no sube nada", async () => {
    setup(transaction());
    fireEvent.change(fileInput(), { target: { files: [] } });
    expect(uploadPaymentReceipt).not.toHaveBeenCalled();
    await screen.findByText(/Aún no hay una cuenta de pago/);
  });
});

describe("InvoiceDetailModal: una tarjeta por plataforma", () => {
  it("cada detalle con su desglose y su fecha efectiva", () => {
    setup(transaction({ details: [detail({ effectiveRechargeDate: "2026-12-11T15:00:00.000Z", status: "COMPLETED" })] }, { status: "PAID" }));
    const card = screen.getByRole("article");
    expect(card).toHaveClass("platformCard", "meta");
    expect(card).toHaveTextContent("Completada");
    expect(plain(card.textContent)).toContain("monto de pautaUS$ 50,00");
    expect(plain(card.textContent)).toContain("total del detalleUS$ 66,13");
    expect(card).toHaveTextContent("fecha efectiva11/12/2026, 10:00");
  });

  it("un detalle pausado lo dice en su estado; sin fecha efectiva, un guion", () => {
    setup(transaction({ details: [detail({ pausedAt: "2026-12-11T15:00:00.000Z" })] }, { status: "PAID" }));
    const card = screen.getByRole("article");
    expect(card).toHaveTextContent("stop · pausada");
    expect(card).toHaveTextContent("fecha efectiva—");
  });

  it("el equipo mete sus acciones en cada tarjeta y un pie debajo", () => {
    setup(transaction({ details: [detail(), detail({ id: "d2", platform: "TIKTOK" })] }, { status: "PAID" }), {
      audience: "team",
      detailActions: (item) => <button type="button">acreditar {item.platform}</button>,
      footer: <button type="button">completar recarga</button>,
    });
    const [meta, tiktok] = screen.getAllByRole("article");
    expect(within(meta!).getByRole("button", { name: "acreditar META" })).toBeInTheDocument();
    expect(within(tiktok!).getByRole("button", { name: "acreditar TIKTOK" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "completar recarga" })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveClass("withFooter");
  });

  it("sin acciones, la tarjeta no reserva hueco para ellas", () => {
    setup(transaction({}, { status: "PAID" }));
    expect(screen.getByRole("article").querySelector(".cardActions")).toBeNull();
  });
});
