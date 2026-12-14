import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPaymentAccount, type PaymentAccount } from "../../lib/payment-account-api";
import PaymentAccountPanel, { PaymentAccountView, paymentDestinationLabel } from "./payment-account-panel";

/* La cuenta de cobro con sus cuatro estados. La API se sustituye; el texto de
   «copiar todo» y la máscara del número son los reales. */
vi.mock("../../lib/payment-account-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/payment-account-api")>()), getPaymentAccount: vi.fn() }));

const account: PaymentAccount = { id: "pa1", bankName: "Produbanco", accountType: "Corriente", accountNumber: "02005405407", holderName: "AND Local Ads S.A.", holderTaxId: "1790000000001", email: null, phone: null, updatedAt: "2026-11-20T15:00:00.000Z", updatedById: null };

beforeEach(() => { vi.mocked(getPaymentAccount).mockReset(); });

describe("PaymentAccountPanel: la cuenta de cobro", () => {
  it("mientras carga, un esqueleto con nombre para el lector", () => {
    vi.mocked(getPaymentAccount).mockReturnValue(new Promise(() => undefined));
    render(<PaymentAccountPanel />);
    expect(screen.getByRole("status", { name: "Cargando los datos de pago" })).toBeInTheDocument();
  });

  it("pide la cuenta de la sucursal que paga", async () => {
    vi.mocked(getPaymentAccount).mockResolvedValue({ account, reference: "AND-NORTE" });
    render(<PaymentAccountPanel clientId="norte" amount={59.51} />);
    expect(await screen.findByText("AND-NORTE")).toBeInTheDocument();
    expect(getPaymentAccount).toHaveBeenCalledWith("norte");
    expect(screen.getByRole("heading").textContent?.replace(/\s/g, " ")).toBe("US$ 59,51");
  });

  it("con datos, la tarjeta copia el bloque entero con la referencia", async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText");
    vi.mocked(getPaymentAccount).mockResolvedValue({ account, reference: "AND-NORTE" });
    render(<PaymentAccountPanel detailed note="Monto exacto" compact />);
    await user.click(await screen.findByRole("button", { name: "copiar todo" }));
    expect(write).toHaveBeenCalledWith("Produbanco\nTipo: Corriente\nNúmero de cuenta: 02005405407\nTitular: AND Local Ads S.A.\nRUC/Identificación: 1790000000001\nReferencia: AND-NORTE");
    expect(screen.getByText("Monto exacto")).toBeInTheDocument();
  });

  it("sin cuenta configurada lo dice, sin botón de reintentar", async () => {
    vi.mocked(getPaymentAccount).mockResolvedValue({ account: null, reference: null });
    render(<PaymentAccountPanel />);
    expect(await screen.findByText(/^Aún no hay/)).toHaveTextContent("Aún no hay una cuenta de pago configurada. Escríbenos y te indicamos a dónde transferir.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("si falla, enseña el motivo y «reintentar» la vuelve a pedir", async () => {
    vi.mocked(getPaymentAccount).mockRejectedValueOnce(new Error("Sin conexión")).mockResolvedValueOnce({ account, reference: null });
    render(<PaymentAccountPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión");
    await userEvent.click(screen.getByRole("button", { name: "reintentar" }));
    expect(await screen.findByRole("heading", { name: "Produbanco" })).toBeInTheDocument();
    expect(getPaymentAccount).toHaveBeenCalledTimes(2);
  });

  it("un fallo sin mensaje usa el texto por defecto", async () => {
    vi.mocked(getPaymentAccount).mockRejectedValue("raro");
    render(<PaymentAccountPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible cargar los datos de pago");
  });
});

describe("PaymentAccountView: el mismo panel con el estado ya cargado", () => {
  it("no pide nada: pinta el estado que recibe", () => {
    render(<PaymentAccountView state={{ status: "ready", data: { account, reference: null } }} retry={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Produbanco" })).toBeInTheDocument();
    expect(getPaymentAccount).not.toHaveBeenCalled();
  });

  it("el reintento es el de quien cargó el estado", async () => {
    const retry = vi.fn();
    render(<PaymentAccountView state={{ status: "error", message: "Falló" }} retry={retry} />);
    await userEvent.click(screen.getByRole("button", { name: "reintentar" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe("paymentDestinationLabel", () => {
  it("dice el banco y los cuatro últimos dígitos", () => {
    expect(paymentDestinationLabel(account)).toBe("Produbanco ••••5407");
  });

  it("sin cuenta devuelve null", () => {
    expect(paymentDestinationLabel(null)).toBeNull();
    expect(paymentDestinationLabel(undefined)).toBeNull();
  });
});
