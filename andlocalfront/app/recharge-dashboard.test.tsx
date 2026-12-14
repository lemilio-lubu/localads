import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { billingBook } from "../test/fixtures-facturacion";
import { getBillingBook } from "./lib/billing-profiles-api";
import { BranchContext } from "./lib/branch-selection";
import { createPostpaidTransaction, getActivationRequests, getMyPautas, getRechargeContext, type Branch, type CreatedTransaction } from "./lib/recharges-api";
import RechargeDashboard from "./recharge-dashboard";

const branch: Branch = { clientId: "c1", accountId: "a1", accountType: "POSTPAGO", name: "Bogati Norte", company: "Bogati" };

vi.mock("./account-shell", () => ({ default: ({ children }: { children: ReactNode }) => <BranchContext value={{ branches: [branch], branch, select: () => undefined }}>{children}</BranchContext> }));
vi.mock("./lib/use-platform-updates", () => ({ usePlatformUpdates: () => 0 }));
vi.mock("./lib/use-payment-account", () => ({ usePaymentAccount: () => [{ status: "loading" }, () => undefined] }));
vi.mock("./lib/billing-profiles-api", async (original) => ({ ...(await original<typeof import("./lib/billing-profiles-api")>()), getBillingBook: vi.fn(), setDefaultBillingProfile: vi.fn(), addBillingProfile: vi.fn() }));
vi.mock("./lib/recharges-api", async (original) => ({ ...(await original<typeof import("./lib/recharges-api")>()), getMyPautas: vi.fn(), getActivationRequests: vi.fn(), getRechargeContext: vi.fn(), createPostpaidTransaction: vi.fn(), createPrepaidTransaction: vi.fn() }));

const created = { details: [{ id: "d1" }], payment: { status: "PENDING" } } as unknown as CreatedTransaction;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getMyPautas).mockResolvedValue([{ id: "pm", platform: "META", externalAccountId: "1", status: "ACTIVE", currentBalance: 0, pendingAmount: 0, activatedAt: null, lastRechargeAt: null }]);
  vi.mocked(getActivationRequests).mockResolvedValue([]);
  vi.mocked(getRechargeContext).mockResolvedValue({ account: { id: "a1", type: "POSTPAGO", creditDays: 30, creditLimit: 5000, creditUsed: 0, creditAvailable: 5000 }, rates: { isd: 0.05, agencyFee: 0.1, vat: 0.15 }, pautas: [] });
  vi.mocked(getBillingBook).mockResolvedValue(billingBook());
});

async function fillAndConfirm() {
  await userEvent.type(await screen.findByLabelText("Monto para Meta"), "300");
  await userEvent.click(screen.getByRole("checkbox", { name: "He leído términos y condiciones" }));
  await userEvent.click(screen.getByRole("button", { name: "recargar" }));
  const slider = within(screen.getByRole("dialog")).getByLabelText("Confirmar recarga: desliza hasta el final o pulsa Enter");
  slider.focus();
  await userEvent.keyboard("{Enter}");
}

describe("RechargeDashboard: a quién se factura la recarga", () => {
  it("envía los datos elegidos, los repite al confirmar y, recibida, dice a qué correo llega; luego vuelve a los de siempre", async () => {
    vi.mocked(createPostpaidTransaction).mockResolvedValue(created);
    render(<RechargeDashboard accountType="flex" />);
    await userEvent.click(await screen.findByRole("button", { name: "cambiar a quién se factura" }));
    await userEvent.click(screen.getByRole("radio", { name: /Inversiones Duarte/ }));
    await userEvent.click(screen.getByRole("button", { name: "usar estos datos" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText(/La factura a crédito quedará a nombre de/)).toBeInTheDocument();
    await fillAndConfirm();
    await waitFor(() => expect(createPostpaidTransaction).toHaveBeenCalled());
    expect(vi.mocked(createPostpaidTransaction).mock.calls[0]![3]).toBe("p1");
    expect(await screen.findByText("Transacción recibida")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("La factura a nombre de Inversiones Duarte llegará a contabilidad@duarte.ec");
    expect(screen.queryByText(/La factura a crédito quedará/)).not.toBeInTheDocument();
  });

  it("si falla, vuelve a pedir la libreta; reintentar con otros datos usa otra clave", async () => {
    vi.mocked(createPostpaidTransaction).mockRejectedValueOnce(new Error("Esos datos de facturación ya no están en tu libreta.")).mockResolvedValueOnce(created);
    render(<RechargeDashboard accountType="flex" />);
    await screen.findByRole("button", { name: "cambiar a quién se factura" });
    await fillAndConfirm();
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("Esos datos de facturación ya no están en tu libreta.");
    expect(vi.mocked(createPostpaidTransaction).mock.calls[0]![3]).toBe("own");
    await waitFor(() => expect(getBillingBook).toHaveBeenCalledTimes(2));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "cambiar a quién se factura" }));
    await userEvent.click(screen.getByRole("radio", { name: /Inversiones Duarte/ }));
    await userEvent.click(screen.getByRole("button", { name: "usar estos datos" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await userEvent.click(await screen.findByRole("button", { name: "recargar" }));
    const slider = within(screen.getByRole("dialog")).getByLabelText("Confirmar recarga: desliza hasta el final o pulsa Enter");
    slider.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(createPostpaidTransaction).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(createPostpaidTransaction).mock.calls;
    expect(second![3]).toBe("p1");
    expect(second![2]).not.toBe(first![2]);
  });

  it("guardar otros datos desde el selector no envía la recarga y deja el selector fuera del formulario", async () => {
    const { addBillingProfile } = await import("./lib/billing-profiles-api");
    vi.mocked(addBillingProfile).mockResolvedValue({ id: "p2", ruc: "1792233445001", name: "Andes Trading", email: "pagos@andes.ec", address: null, phone: null, isDefault: false });
    render(<RechargeDashboard accountType="flex" />);
    await userEvent.type(await screen.findByLabelText("Monto para Meta"), "300");
    await userEvent.click(screen.getByRole("checkbox", { name: "He leído términos y condiciones" }));
    await userEvent.click(screen.getByRole("button", { name: "cambiar a quién se factura" }));
    expect(screen.getByRole("dialog").closest("form")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "facturar con otros datos" }));
    await userEvent.type(screen.getByLabelText("RUC"), "1792233445001");
    await userEvent.type(screen.getByLabelText("Nombre o razón social"), "Andes Trading");
    await userEvent.type(screen.getByLabelText("Correo"), "pagos@andes.ec");
    await userEvent.click(screen.getByRole("button", { name: "guardar y usar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getAllByText("Andes Trading").length).toBeGreaterThan(0);
    expect(screen.getByText(/La factura a crédito quedará a nombre de/)).toHaveTextContent("Andes Trading");
    expect(createPostpaidTransaction).not.toHaveBeenCalled();
  });

  it("si la libreta no carga, la recarga sale sin elección y el servidor usa la predeterminada", async () => {
    vi.mocked(getBillingBook).mockRejectedValue(new Error("sin conexión"));
    vi.mocked(createPostpaidTransaction).mockResolvedValue(created);
    render(<RechargeDashboard accountType="flex" />);
    expect(await screen.findByText(/No pudimos cargar a quién se factura/)).toBeInTheDocument();
    await fillAndConfirm();
    await waitFor(() => expect(createPostpaidTransaction).toHaveBeenCalled());
    expect(vi.mocked(createPostpaidTransaction).mock.calls[0]![3]).toBeUndefined();
    expect(await screen.findByText(/Tu factura te llegará de manera automática/)).toBeInTheDocument();
  });
});
