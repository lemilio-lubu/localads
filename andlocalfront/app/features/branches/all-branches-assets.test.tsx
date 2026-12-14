import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BranchContext, takeOpenOnArrival } from "../../lib/branch-selection";
import { onRealtimeConnect, subscribeRealtime } from "../../lib/realtime-socket";
import { getMyPayablePayments, getMyWallet, getRechargeContext, type Branch, type PayablePayment, type RechargeContext, type WalletResponse } from "../../lib/recharges-api";
import AllBranchesAssets from "./all-branches-assets";

/* «Tus activos» con «Todas las sucursales»: una tarjeta por sucursal y la del
   total. Se sustituyen los puertos (billetera, contexto de recarga, lo que se
   debe y el socket que avisa de cambios); la selección de sucursal la da el
   contexto. El saldo total «cuenta» la primera vez de la sesión: casi todas
   las pruebas marcan que ya se contó para leer el número final. */
vi.mock("../../lib/recharges-api", () => ({ getMyWallet: vi.fn(), getRechargeContext: vi.fn(), getMyPayablePayments: vi.fn() }));
vi.mock("../../lib/realtime-socket", () => ({ subscribeRealtime: vi.fn(), onRealtimeConnect: vi.fn() }));

const branches: Branch[] = [
  { clientId: "norte", accountId: "a1", accountType: "POSTPAGO", name: "Migo Norte", company: "Migo" },
  { clientId: "sur", accountId: "a2", accountType: "PREPAGO", name: "Migo Sur", company: "Migo" },
];
const pauta = (id: string, platform: "META" | "GOOGLE" | "TIKTOK", currentBalance: number, status: "ACTIVE" | "INACTIVE" = "ACTIVE") => ({ id, platform, externalAccountId: null, status, currentBalance, pendingAmount: 0, activatedAt: null, lastRechargeAt: null });
const wallets: Record<string, WalletResponse> = {
  norte: { balanceTotal: 100.1, pendingTotal: 20, pautas: [pauta("pm", "META", 80), pauta("pg", "GOOGLE", 20.1), pauta("pt", "TIKTOK", 0, "INACTIVE")] },
  sur: { balanceTotal: 50.2, pendingTotal: 0, pautas: [pauta("ps", "TIKTOK", 50.2, "INACTIVE")] },
};
const postpaidContext: RechargeContext = { account: { id: "a1", type: "POSTPAGO", creditDays: 30, creditLimit: 2000, creditUsed: 500, creditAvailable: 1500 }, rates: { isd: 0.05, agencyFee: 0.1, vat: 0.15 }, pautas: [] };
const prepaidContext: RechargeContext = { ...postpaidContext, account: { ...postpaidContext.account, id: "a2", type: "PREPAGO" } };
const payable = (overrides: Partial<PayablePayment>): PayablePayment => ({ paymentId: "p1", transactionId: "t1", transactionCode: "REC-1", clientId: "norte", clientName: "Migo Norte", status: "IN_CREDIT", expectedAmount: 59.51, dueDate: null, createdAt: "2026-12-05T15:00:00.000Z", ...overrides });

let platformsChanged: (() => void) | null = null;
const stops = { changes: vi.fn(), connect: vi.fn() };

beforeEach(() => {
  window.sessionStorage.clear();
  window.sessionStorage.setItem("activos-total-contado", "1");
  platformsChanged = null;
  vi.mocked(subscribeRealtime).mockReset().mockImplementation((_event, handler) => { platformsChanged = handler as () => void; return stops.changes; });
  vi.mocked(onRealtimeConnect).mockReset().mockReturnValue(stops.connect);
  vi.mocked(getMyWallet).mockReset().mockImplementation(async (clientId) => wallets[clientId!]!);
  vi.mocked(getRechargeContext).mockReset().mockImplementation(async (clientId) => (clientId === "norte" ? postpaidContext : prepaidContext));
  vi.mocked(getMyPayablePayments).mockReset().mockResolvedValue([payable({ paymentId: "p1", status: "OVERDUE", expectedAmount: 838.47 }), payable({ paymentId: "p2", expectedAmount: 59.51 })]);
});
afterEach(() => vi.useRealTimers());

async function setup(list: Branch[] = branches) {
  const select = vi.fn();
  const view = render(<BranchContext.Provider value={{ branches: list, branch: null, select }}><AllBranchesAssets /></BranchContext.Provider>);
  await act(async () => undefined);
  return { ...view, select };
}

const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ");
const deck = () => screen.getByRole("region", { name: "Balance de todas tus sucursales" });
const totalCard = () => deck().querySelector<HTMLElement>(".totalCard")!;
const cardOf = (name: string) => screen.getByRole("button", { name: new RegExp(`(Abrir|Cerrar) ${name}`) }).parentElement!;

describe("AllBranchesAssets: cargando", () => {
  it("antes de tener datos, una tarjeta por sucursal sin saldo y el total consultando", () => {
    vi.mocked(getMyWallet).mockReturnValue(new Promise(() => undefined));
    render(<BranchContext.Provider value={{ branches, branch: null, select: vi.fn() }}><AllBranchesAssets /></BranchContext.Provider>);
    expect(deck()).toHaveAttribute("aria-busy", "true");
    expect(cardOf("Migo Norte")).toHaveTextContent("saldo en plataformas…");
    expect(totalCard()).toHaveTextContent("consultando balance…");
    expect(deck().style.getPropertyValue("--card-count")).toBe("2");
  });

  it("sin sucursales, el mazo guarda sitio para una tarjeta", async () => {
    await setup([]);
    expect(deck().style.getPropertyValue("--card-count")).toBe("1");
  });
});

describe("AllBranchesAssets: con datos", () => {
  it("pide billetera y contexto de cada sucursal, y lo que se debe solo a las de pospago", async () => {
    await setup();
    expect(getMyWallet).toHaveBeenCalledWith("norte");
    expect(getMyWallet).toHaveBeenCalledWith("sur");
    expect(getRechargeContext).toHaveBeenCalledWith("norte");
    expect(getRechargeContext).toHaveBeenCalledWith("sur");
    expect(getMyPayablePayments).toHaveBeenCalledOnce();
    expect(getMyPayablePayments).toHaveBeenCalledWith("norte");
    expect(deck()).toHaveAttribute("aria-busy", "false");
  });

  it("cada tarjeta dice su sucursal, tipo y saldo; lo pendiente solo si hay", async () => {
    await setup();
    const norte = cardOf("Migo Norte");
    expect(plain(norte.textContent)).toContain("saldo en plataformasUS$ 100,10+ US$ 20,00 en camino");
    const sur = cardOf("Migo Sur");
    expect(within(sur).getByText("prepago")).not.toHaveAttribute("data-late");
    expect(sur).not.toHaveTextContent("en camino");
  });

  it("una sucursal con un pago vencido lo dice en su chip", async () => {
    await setup();
    expect(within(cardOf("Migo Norte")).getByText("pago vencido")).toHaveAttribute("data-late", "true");
  });

  it("pospago al día dice pospago", async () => {
    vi.mocked(getMyPayablePayments).mockResolvedValue([payable({})]);
    await setup();
    expect(within(cardOf("Migo Norte")).getByText("pospago")).toBeInTheDocument();
  });

  it("el total suma en centavos, dice cuántas sucursales y lo que está en camino", async () => {
    await setup();
    expect(plain(totalCard().textContent)).toContain("saldo total · 2 sucursalesUS$ 150,30+ US$ 20,00 en camino");
  });

  it("sin nada en camino, el total no lo menciona", async () => {
    vi.mocked(getMyWallet).mockImplementation(async (clientId) => ({ ...wallets[clientId!]!, pendingTotal: 0 }));
    await setup();
    expect(totalCard()).not.toHaveTextContent("en camino");
  });

  it("lo que se debe: total, vencidos y enlace a las facturas de la única sucursal que debe", async () => {
    await setup();
    expect(plain(totalCard().textContent)).toContain("por pagar US$ 897,98 · 1 pago vencido · ver tus facturas");
    expect(within(totalCard()).getByRole("link", { name: "ver tus facturas" })).toHaveAttribute("href", "/flex/facturas?sucursal=norte");
    expect(totalCard()).toHaveTextContent("El crédito es de cada sucursal: lo ves al abrir su tarjeta.");
  });

  it("si deben varias, el enlace lleva a la lista con todas; varios vencidos en plural", async () => {
    vi.mocked(getMyPayablePayments).mockImplementation(async (clientId) => [payable({ clientId, status: "OVERDUE" })]);
    await setup([branches[0]!, { ...branches[1]!, accountType: "POSTPAGO" }]);
    expect(totalCard()).toHaveTextContent("2 pagos vencidos");
    expect(within(totalCard()).getByRole("link", { name: "ver tus facturas" })).toHaveAttribute("href", "/flex/facturas");
  });

  it("deuda sin vencidos no menciona vencidos", async () => {
    vi.mocked(getMyPayablePayments).mockResolvedValue([payable({})]);
    await setup();
    expect(totalCard()).not.toHaveTextContent("vencido");
  });

  it("sin deuda ni pospago, ni «por pagar» ni la nota del crédito; «recarga ahora» va a prepago", async () => {
    await setup([branches[1]!]);
    expect(totalCard()).not.toHaveTextContent("por pagar");
    expect(totalCard()).not.toHaveTextContent("El crédito es de cada sucursal");
    expect(within(totalCard()).getByRole("link", { name: "recarga ahora" })).toHaveAttribute("href", "/prepago");
  });

  it("solo pospago: «recarga ahora» va al portal pospago", async () => {
    await setup([branches[0]!]);
    expect(within(totalCard()).getByRole("link", { name: "recarga ahora" })).toHaveAttribute("href", "/flex");
  });

  it("si el contexto o lo que se debe fallan, se sigue enseñando lo demás", async () => {
    vi.mocked(getRechargeContext).mockRejectedValue(new Error("x"));
    vi.mocked(getMyPayablePayments).mockRejectedValue(new Error("x"));
    await setup();
    expect(totalCard()).not.toHaveTextContent("por pagar");
    await userEvent.click(screen.getByRole("button", { name: "Abrir Migo Norte" }));
    expect(cardOf("Migo Norte")).toHaveTextContent("pagas antes de cada recarga");
  });

  it("un cambio en las plataformas (socket) vuelve a pedir; al desmontar se da de baja", async () => {
    const { unmount } = await setup();
    expect(subscribeRealtime).toHaveBeenCalledWith("platforms:changed", expect.any(Function));
    vi.mocked(getMyWallet).mockImplementation(async (clientId) => ({ ...wallets[clientId!]!, balanceTotal: 1 }));
    await act(async () => platformsChanged?.());
    expect(plain(totalCard().textContent)).toContain("US$ 2,00");
    unmount();
    expect(stops.changes).toHaveBeenCalled();
    expect(stops.connect).toHaveBeenCalled();
  });
});

describe("AllBranchesAssets: abrir una sucursal", () => {
  it("tocarla la abre: sus pautas activas, su crédito y el enlace a su detalle", async () => {
    await setup();
    const toggle = screen.getByRole("button", { name: "Abrir Migo Norte" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Cerrar Migo Norte" })).toHaveAttribute("aria-expanded", "true");
    const norte = cardOf("Migo Norte");
    expect(norte).toHaveAttribute("data-selected", "true");
    expect(screen.getByRole("button", { name: /^Meta US\$\s80,00, ver en Migo Norte$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Google US\$\s20,10, ver en Migo Norte$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^TikTok/ })).not.toBeInTheDocument();
    expect(plain(norte.querySelector(".credit")?.textContent)).toBe("crédito disponible US$ 1.500,00 de US$ 2.000,00 · 30 días");
    expect(deck()).toHaveAttribute("data-has-selection", "true");
    expect(deck().style.getPropertyValue("--total-top")).toBe("328px");
  });

  it("una plataforma lleva a esa sucursal con su tarjeta abierta", async () => {
    const { select } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Abrir Migo Norte" }));
    await userEvent.click(screen.getByRole("button", { name: /^Google/ }));
    expect(select).toHaveBeenCalledWith("norte");
    expect(takeOpenOnArrival("norte")).toBe("pg");
  });

  it("«ver detalle» elige la sucursal en el filtro", async () => {
    const { select } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Abrir Migo Sur" }));
    await userEvent.click(screen.getByRole("button", { name: /ver detalle de Migo Sur/ }));
    expect(select).toHaveBeenCalledWith("sur");
    expect(takeOpenOnArrival("sur")).toBeNull();
  });

  it("prepago sin pautas activas: lo dice y que paga antes de cada recarga", async () => {
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "Abrir Migo Sur" }));
    const sur = cardOf("Migo Sur");
    expect(sur).toHaveTextContent("sin pautas activas");
    expect(sur).toHaveTextContent("pagas antes de cada recarga");
  });

  it("abrir otra cierra la anterior; tocar la abierta la cierra", async () => {
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "Abrir Migo Norte" }));
    await userEvent.click(screen.getByRole("button", { name: "Abrir Migo Sur" }));
    expect(screen.getByRole("button", { name: "Abrir Migo Norte" })).toHaveAttribute("aria-expanded", "false");
    expect(cardOf("Migo Norte").style.zIndex).toBe("2");
    expect(cardOf("Migo Sur").style.zIndex).toBe("1");
    await userEvent.click(screen.getByRole("button", { name: "Cerrar Migo Sur" }));
    expect(deck()).toHaveAttribute("data-has-selection", "false");
    expect(deck().style.getPropertyValue("--total-top")).toBe("");
  });
});

describe("AllBranchesAssets: error", () => {
  it("si falla la billetera: balance no disponible, el motivo y reintentar", async () => {
    vi.mocked(getMyWallet).mockRejectedValueOnce(new Error("Sin conexión"));
    await setup();
    expect(totalCard()).toHaveTextContent("balance no disponible");
    expect(totalCard()).toHaveTextContent("—");
    expect(totalCard()).not.toHaveTextContent("en camino");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("No pudimos cargar tus activos");
    expect(alert).toHaveTextContent("Sin conexión");
    await userEvent.click(within(alert).getByRole("button", { name: "reintentar" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(totalCard()).toHaveTextContent("saldo total · 2 sucursales");
  });

  it("un fallo sin mensaje usa el texto por defecto", async () => {
    vi.mocked(getMyWallet).mockRejectedValue("raro");
    await setup();
    expect(screen.getByRole("alert")).toHaveTextContent("No fue posible cargar tus activos");
  });

  it("si la respuesta llega después de salir de la pantalla, no se usa", async () => {
    let fail: (reason: Error) => void = () => undefined;
    let finish: (value: WalletResponse) => void = () => undefined;
    vi.mocked(getMyWallet).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockReturnValueOnce(new Promise((done) => { finish = done; }));
    const first = render(<BranchContext.Provider value={{ branches: [branches[1]!], branch: null, select: vi.fn() }}><AllBranchesAssets /></BranchContext.Provider>);
    first.unmount();
    await act(async () => fail(new Error("tarde")));
    const second = render(<BranchContext.Provider value={{ branches: [branches[1]!], branch: null, select: vi.fn() }}><AllBranchesAssets /></BranchContext.Provider>);
    second.unmount();
    await act(async () => finish(wallets.sur!));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("AllBranchesAssets: medidas y el total que cuenta", () => {
  it("lee las medidas del mazo cuando cambia de tamaño y deja de observar al salir", async () => {
    const disconnect = vi.fn();
    const original = window.ResizeObserver;
    window.ResizeObserver = class { constructor(private readonly callback: ResizeObserverCallback) {} observe() { this.callback([], this as unknown as ResizeObserver); } unobserve() {} disconnect() { disconnect(); } } as unknown as typeof ResizeObserver;
    const { unmount } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Abrir Migo Norte" }));
    expect(deck().style.getPropertyValue("--total-top")).toBe("328px");
    unmount();
    expect(disconnect).toHaveBeenCalled();
    window.ResizeObserver = original;
  });

  it("la primera vez de la sesión el total cuenta de 0 a su valor en 0,6 s, y lo recuerda", async () => {
    window.sessionStorage.clear();
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    await setup();
    const amount = () => Number(plain(totalCard().querySelector("strong")?.textContent)?.replace(/[^\d,]/g, "").replace(",", "."));
    act(() => { vi.advanceTimersByTime(100); });
    expect(amount()).toBeGreaterThan(0);
    expect(amount()).toBeLessThan(150.3);
    act(() => { vi.advanceTimersByTime(600); });
    expect(amount()).toBe(150.3);
    expect(window.sessionStorage.getItem("activos-total-contado")).toBe("1");
  });
});
