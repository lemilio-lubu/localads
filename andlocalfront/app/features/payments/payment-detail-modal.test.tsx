import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { paymentGroup, recharge } from "../../../test/fixtures";
import { fetchAuthenticatedFile } from "../../lib/auth-api";
import type { PaymentGroup } from "../../lib/recharges-api";
import PaymentDetailModal from "./payment-detail-modal";

/* El detalle de una transferencia que paga varias recargas. Los archivos se
   piden con sesión: se sustituye fetchAuthenticatedFile y se comprueba qué
   URL pide el visor al abrir cada documento. */
vi.mock("../../lib/auth-api", () => ({ fetchAuthenticatedFile: vi.fn() }));

beforeEach(() => {
  vi.mocked(fetchAuthenticatedFile).mockReset().mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:documento"), revokeObjectURL: vi.fn() });
});

function setup(payment: PaymentGroup | null = paymentGroup()) {
  const onClose = vi.fn();
  const onOpenRecharge = vi.fn();
  const view = render(<PaymentDetailModal payment={payment} onClose={onClose} onOpenRecharge={onOpenRecharge} />);
  return { ...view, onClose, onOpenRecharge, payment };
}

const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ");
const invoicesRing = () => screen.getByRole("button", { name: /^facturas/ });
const receiptRing = () => screen.getByRole("button", { name: /^transf\./ });
const field = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;

describe("PaymentDetailModal: lo que es de la transferencia entera", () => {
  it("sin pago no hay diálogo", () => {
    setup(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("dice código, fecha, estado y total del pago", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Detalle del pago" })).toBeInTheDocument();
    expect(within(field("Código")).getByRole("button", { name: /TX-1/ })).toBeInTheDocument();
    expect(field("Fecha")).toHaveTextContent("10/12/2026, 10:00");
    expect(field("Estado de pago")).toHaveTextContent("Pagado");
  });

  it("la etiqueta del importe es «Total» y lleva la suma de la transferencia", () => {
    setup();
    expect(screen.getByText("Total", { selector: "dt" })).toBeInTheDocument();
    expect(plain(field("Total").textContent)).toBe("US$ 1.001,13");
    expect(field("Total")).toHaveClass("total");
  });

  it("sin código de pago se ve un guion", () => {
    setup(paymentGroup({ paymentCode: null }));
    expect(field("Código")).toHaveTextContent("—");
  });

  it("Escape avisa de cerrar", async () => {
    const { onClose } = setup();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("PaymentDetailModal: el círculo de facturas", () => {
  it("sin facturas y varias recargas: llegan al acreditarlas, sin nada que abrir", () => {
    setup(paymentGroup({ invoices: [] }));
    expect(invoicesRing()).toBeDisabled();
    expect(screen.getByText("Llegan al acreditar tus recargas")).toBeInTheDocument();
  });

  it("sin facturas y una sola recarga: el mismo aviso en singular", () => {
    setup(paymentGroup({ invoices: [], recharges: [recharge()] }));
    expect(invoicesRing()).toBeDisabled();
    expect(screen.getByText("Llega al acreditar tu recarga")).toBeInTheDocument();
  });

  it("una factura de una recarga: su número corto, y abrirla la pide al visor", async () => {
    const payment = paymentGroup({ recharges: [recharge()], invoices: [{ transactionId: "r1", invoiceNumber: "001-001-000000123-TX-1", documentUrl: "/files/invoices/i1/content" }] });
    setup(payment);
    expect(screen.getByText("001-001-000000123…")).toHaveAttribute("title", "001-001-000000123-TX-1");
    expect(invoicesRing()).not.toHaveAttribute("aria-expanded");
    await userEvent.click(invoicesRing());
    expect(await screen.findByRole("dialog", { name: "Visor de factura 001-001-000000123-TX-1" })).toBeInTheDocument();
    expect(fetchAuthenticatedFile).toHaveBeenCalledWith("/api/v1/files/invoices/i1/content");
  });

  it("una factura de varias recargas: dice cuántas van emitidas y abre esa directamente", async () => {
    const payment = paymentGroup();
    setup({ ...payment, invoices: payment.invoices.slice(0, 1) });
    expect(screen.getByText("1 de 3 emitidas")).toBeInTheDocument();
    await userEvent.click(invoicesRing());
    expect(await screen.findByRole("dialog", { name: "Visor de factura 001-001-000001" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Facturas de este pago" })).not.toBeInTheDocument());
  });

  it("varias facturas, aún no todas: «2 de 3 emitidas»", () => {
    const payment = paymentGroup();
    setup({ ...payment, invoices: payment.invoices.slice(0, 2) });
    expect(screen.getByText("2 de 3 emitidas")).toBeInTheDocument();
  });

  it("todas emitidas: «Las 3 emitidas» y el círculo despliega cuál abrir", async () => {
    setup();
    expect(screen.getByText("Las 3 emitidas")).toBeInTheDocument();
    expect(invoicesRing()).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(invoicesRing());
    expect(invoicesRing()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("dialog", { name: "Facturas de este pago" })).toBeInTheDocument();
    await userEvent.click(invoicesRing());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Facturas de este pago" })).not.toBeInTheDocument());
  });

  it("elegir una factura del menú cierra el menú y la abre en el visor", async () => {
    setup();
    await userEvent.click(invoicesRing());
    await userEvent.click(screen.getByRole("button", { name: /Migo Sur/ }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Facturas de este pago" })).not.toBeInTheDocument());
    expect(await screen.findByRole("dialog", { name: "Visor de factura 001-001-000003" })).toBeInTheDocument();
    expect(fetchAuthenticatedFile).toHaveBeenCalledWith("/api/v1/files/invoices/i3/content");
  });

  it("cerrar el detalle con el menú abierto lo deja cerrado al volver a abrir", async () => {
    const { rerender, onClose, payment } = setup();
    await userEvent.click(invoicesRing());
    await userEvent.click(screen.getByRole("button", { name: "Cerrar modal" }));
    expect(onClose).toHaveBeenCalledOnce();
    rerender(<PaymentDetailModal payment={payment} onClose={onClose} onOpenRecharge={vi.fn()} />);
    expect(invoicesRing()).toHaveAttribute("aria-expanded", "false");
  });
});

describe("PaymentDetailModal: el círculo de la transferencia", () => {
  it("con comprobante, su nombre recortado y abrirlo pide el archivo por su id", async () => {
    setup();
    expect(screen.getByText("WhatsApp Image….jpeg")).toHaveAttribute("title", "WhatsApp Image 2026.jpeg");
    await userEvent.click(receiptRing());
    expect(await screen.findByRole("dialog", { name: "Visor de WhatsApp Image 2026.jpeg" })).toBeInTheDocument();
    expect(fetchAuthenticatedFile).toHaveBeenCalledWith("/api/v1/files/receipts/rc1/content");
  });

  it("cerrar el visor vuelve al detalle", async () => {
    setup();
    await userEvent.click(receiptRing());
    await userEvent.click(await screen.findByRole("button", { name: "Cerrar visor" }));
    expect(screen.queryByRole("dialog", { name: /Visor/ })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Detalle del pago" })).toBeInTheDocument();
  });

  it("sin comprobante, «Sin comprobante» y nada que abrir", () => {
    setup(paymentGroup({ receipt: null }));
    expect(receiptRing()).toBeDisabled();
    expect(screen.getByText("Sin comprobante")).toBeInTheDocument();
  });
});

describe("PaymentDetailModal: un bloque por sucursal", () => {
  it("cuenta recargas y sucursales", () => {
    setup();
    expect(screen.getByText("3 recargas · 2 sucursales")).toBeInTheDocument();
  });

  it("de una sola sucursal no dice sucursales", () => {
    setup(paymentGroup({ recharges: [recharge({ id: "r1" }), recharge({ id: "r2" })] }));
    expect(screen.getByText("2 recargas")).toBeInTheDocument();
  });

  /* Bug: el contador no tiene singular. Un pago de una sola recarga (el
     componente lo contempla: «Llega al acreditar tu recarga») dice «1 recargas». */
  it("con una sola recarga dice «1 recarga», en singular", () => {
    setup(paymentGroup({ recharges: [recharge()] }));
    expect(screen.getByText("1 recarga")).toBeInTheDocument();
  });

  it("cada sucursal dice cuántas recargas y su subtotal, sumado en centavos", () => {
    setup();
    const norte = screen.getByRole("region", { name: "Migo Norte" });
    expect(plain(within(norte).getByText(/recargas ·/).textContent)).toBe("2 recargas · US$ 897,98");
    const sur = screen.getByRole("region", { name: "Migo Sur" });
    expect(plain(within(sur).getByText(/recarga ·/).textContent)).toBe("1 recarga · US$ 103,15");
  });

  it("cada fila nombra sus plataformas e importe y abre su recarga", async () => {
    const { onOpenRecharge } = setup();
    const row = screen.getByRole("button", { name: /^Ver recarga de google, tiktok, meta, US\$\s838,47$/ });
    expect(row).toHaveAttribute("aria-haspopup", "dialog");
    await userEvent.click(row);
    expect(onOpenRecharge).toHaveBeenCalledWith("r1");
    await userEvent.click(screen.getByRole("button", { name: /^Ver recarga de tiktok, google/ }));
    expect(onOpenRecharge).toHaveBeenLastCalledWith("r3");
  });

  it("abrir una recarga cierra el menú de facturas si estaba abierto", async () => {
    setup();
    await userEvent.click(invoicesRing());
    await userEvent.click(screen.getByRole("button", { name: /^Ver recarga de tiktok, US/ }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Facturas de este pago" })).not.toBeInTheDocument());
  });

  it("del mismo día que el pago y completada: solo plataformas e importe, sin fecha ni estado", () => {
    setup(paymentGroup({ recharges: [recharge({ id: "r1", platforms: ["TIKTOK"] })] }));
    const row = screen.getByRole("button", { name: /^Ver recarga de tiktok/ });
    expect(row).not.toHaveTextContent("10/12/2026");
    expect(row).not.toHaveTextContent("Completada");
    expect(row.querySelector(".meta")).toBeNull();
  });

  it("de otro día que el pago: dice su fecha", () => {
    setup(paymentGroup({ recharges: [recharge({ id: "r1", platforms: ["META"], createdAt: "2026-12-08T15:00:00.000Z" })] }));
    const row = screen.getByRole("button", { name: /^Ver recarga de meta/ });
    expect(row).toHaveTextContent("08/12/2026");
    expect(row).not.toHaveTextContent("Completada");
  });

  it("sin completar: dice su estado, y no la fecha si es la del pago", () => {
    setup(paymentGroup({ recharges: [recharge({ id: "r1", platforms: ["META"], rechargeStatus: "PROCESSING" })] }));
    const row = screen.getByRole("button", { name: /^Ver recarga de meta/ });
    expect(within(row).getByText("En proceso")).toHaveClass("status");
    expect(row).not.toHaveTextContent("10/12/2026");
  });

  it("de otro día y sin completar: fecha y estado", () => {
    setup(paymentGroup({ recharges: [recharge({ id: "r1", platforms: ["META"], rechargeStatus: "APPROVED", createdAt: "2026-12-01T15:00:00.000Z" })] }));
    const row = screen.getByRole("button", { name: /^Ver recarga de meta/ });
    expect(row).toHaveTextContent("01/12/2026");
    expect(row).toHaveTextContent("Aprobada");
  });
});
