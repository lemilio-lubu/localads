import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recharge } from "../../../test/fixtures";
import { adminClient } from "../../../test/fixtures-clientes";
import { getAdminClientDetail, type AdminClient, type AdminClientDetail } from "../../lib/admin-clients-api";
import { getAdminTransactionsPage, type AdminTransactionPage } from "../../lib/admin-recharges-api";
import type { TransactionListItem } from "../../lib/recharges-api";
import ClientDetailModal from "./client-detail-modal";

vi.mock("../../lib/admin-clients-api", () => ({ getAdminClientDetail: vi.fn() }));
vi.mock("../../lib/admin-recharges-api", () => ({ getAdminTransactionsPage: vi.fn() }));

/* Hoy, para los plazos: 13 de diciembre de 2026 a mediodía en Guayaquil. */
const today = new Date("2026-12-13T17:00:00.000Z");

const postpago = (creditDays = 30): AdminClient["account"] => ({ id: "a1", type: "POSTPAGO", status: "ACTIVE", creditDays, creditLimit: 1000, platforms: ["META", "TIKTOK"] });

function page(items: TransactionListItem[]): AdminTransactionPage {
  return { items, totals: { pautaAmount: 0, totalAmount: 0, payments: 0, unpaid: 0 } } as unknown as AdminTransactionPage;
}

function respond(items: TransactionListItem[], summary: AdminClientDetail["platformSummary"] = []) {
  vi.mocked(getAdminTransactionsPage).mockResolvedValue(page(items));
  vi.mocked(getAdminClientDetail).mockImplementation(async (id) => ({ ...adminClient({ id }), platformSummary: summary }));
}

const money = (text: string | null | undefined) => text?.replace(/\s/g, " ");
/* El valor de una tarjeta de métrica: lo que va junto a su etiqueta. */
const metric = (label: string) => money(screen.getByText(label, { selector: "small" }).parentElement?.querySelector("strong")?.textContent);
/* La etiqueta del tipo de cuenta parte la palabra con un <b>: «cliente <b>pos</b>pago». */
const badge = (text: string) => screen.getByText((_, element) => element?.tagName === "SPAN" && element.textContent === text);

const history = [
  recharge({ id: "t1", paymentCode: "TX-1", rechargeStatus: "COMPLETED", paymentStatus: "PAID", pautaAmount: 100, platforms: ["META", "GOOGLE"], createdAt: "2026-12-10T15:00:00.000Z" }),
  recharge({ id: "t2", paymentCode: null, rechargeStatus: "REJECTED", paymentStatus: "REJECTED", pautaAmount: 500, platforms: ["TIKTOK"], createdAt: "2026-11-05T15:00:00.000Z" }),
  recharge({ id: "t3", paymentCode: null, rechargeStatus: "APPROVED", paymentStatus: "IN_CREDIT", pautaAmount: 50, platforms: ["META"], dueDate: "2026-12-20T15:00:00.000Z", createdAt: "2026-10-20T15:00:00.000Z" }),
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(today);
});
afterEach(() => vi.useRealTimers());

describe("ClientDetailModal: ficha de un cliente", () => {
  it("sin cliente no pinta nada ni consulta", () => {
    render(<ClientDetailModal client={null} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getAdminTransactionsPage).not.toHaveBeenCalled();
  });

  it("mientras consulta lo dice en cada dato que espera", () => {
    vi.mocked(getAdminTransactionsPage).mockReturnValue(new Promise(() => undefined));
    vi.mocked(getAdminClientDetail).mockReturnValue(new Promise(() => undefined));
    render(<ClientDetailModal client={adminClient({ account: postpago() })} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Migo Norte" })).toBeInTheDocument();
    expect(getAdminTransactionsPage).toHaveBeenCalledWith({ clientId: "c1", limit: 100 });
    expect(getAdminClientDetail).toHaveBeenCalledWith("c1");
    expect(screen.getByText("Consultando recargas…")).toBeInTheDocument();
    expect(metric("próximo vencimiento")).toBe("consultando…");
    expect(metric("plazo")).toBe("30 días");
    expect(screen.getByText("consumo promedio mensual").nextElementSibling).toHaveTextContent("consultando…");
    expect(screen.getByText("Consultando recargas…").parentElement).toHaveAttribute("aria-busy", "true");
  });

  it("con historia resume inversión, promedio, operaciones y participación sin contar las rechazadas", async () => {
    respond(history, [{ platform: "META", requested: 300, operations: 2 }, { platform: "GOOGLE", requested: 100, operations: 1 }]);
    render(<ClientDetailModal client={adminClient({ account: postpago() })} onClose={vi.fn()} />);
    await screen.findByText("TX-1");
    expect(badge("cliente pospago")).toBeInTheDocument();
    expect(metric("operaciones")).toBe("3");
    expect(metric("inversión")).toBe("US$ 150,00");
    /* De octubre a diciembre: tres meses de historia. */
    expect(money(screen.getByText("consumo promedio mensual").nextElementSibling?.textContent)).toBe("US$ 50,00");
    expect(money(screen.getByText("última recarga").nextElementSibling?.textContent)).toBe("US$ 100,00");
    expect(screen.getByText("operaciones con meta").previousElementSibling).toHaveTextContent("2");
    expect(screen.getByText("operaciones con google").previousElementSibling).toHaveTextContent("1");
    expect(screen.getByText("operaciones con tiktok").previousElementSibling).toHaveTextContent("0");
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("0%")).toBeInTheDocument();
  });

  it("el plazo cuenta hasta el pago abierto más antiguo", async () => {
    respond(history);
    render(<ClientDetailModal client={adminClient({ account: postpago() })} onClose={vi.fn()} />);
    await screen.findByText("TX-1");
    expect(metric("plazo")).toBe("7 días");
    expect(metric("próximo vencimiento")).toBe("20/12/2026");
  });

  it("un pago vencido cambia la etiqueta a «vencido desde» y cuenta los días de retraso", async () => {
    respond([recharge({ rechargeStatus: "PROCESSING", paymentStatus: "OVERDUE", dueDate: "2026-12-10T15:00:00.000Z" })]);
    render(<ClientDetailModal client={adminClient({ account: postpago() })} onClose={vi.fn()} />);
    expect(await screen.findByText("vencido desde")).toBeInTheDocument();
    expect(metric("plazo")).toBe("vencido hace 3 días");
    expect(metric("vencido desde")).toBe("10/12/2026");
  });

  it("pospago sin deuda abierta muestra el plazo acordado; prepago, que no aplica", async () => {
    respond([recharge({ paymentStatus: "PAID" })]);
    const { rerender } = render(<ClientDetailModal client={adminClient({ account: postpago(45) })} onClose={vi.fn()} />);
    await screen.findByText("TX-1");
    expect(metric("plazo")).toBe("45 días");
    expect(metric("próximo vencimiento")).toBe("—");
    rerender(<ClientDetailModal client={adminClient({ id: "c2" })} onClose={vi.fn()} />);
    await waitFor(() => expect(metric("plazo")).toBe("no aplica"));
    expect(badge("cliente prepago")).toBeInTheDocument();
  });

  it("con un solo mes de historia el promedio dice «sin histórico»", async () => {
    respond([recharge({ createdAt: "2026-12-01T15:00:00.000Z" })]);
    render(<ClientDetailModal client={adminClient()} onClose={vi.fn()} />);
    expect(await screen.findByText("sin histórico")).toBeInTheDocument();
  });

  it.each([
    ["REQUESTED", 1],
    ["APPROVED", 2],
    ["PROCESSING", 3],
    ["COMPLETED", 4],
  ])("el ciclo de una recarga %s marca %i pasos", async (status, steps) => {
    respond([recharge({ rechargeStatus: status as TransactionListItem["rechargeStatus"], paymentStatus: "PENDING" })]);
    render(<ClientDetailModal client={adminClient()} onClose={vi.fn()} />);
    const cycle = (await screen.findByRole("heading", { name: "Ciclo más reciente" })).parentElement!;
    const items = within(cycle).getAllByRole("listitem");
    expect(items.slice(0, 4).filter((item) => item.getAttribute("data-active") === "true")).toHaveLength(steps);
    expect(within(cycle).getByText("Pendiente")).toBeInTheDocument();
  });

  it("solo enseña las cuatro recargas más recientes; sin código de pago dice «por pagar»", async () => {
    respond(Array.from({ length: 6 }, (_, index) => recharge({ id: `r${index}`, paymentCode: index === 0 ? null : `TX-${index}` })));
    render(<ClientDetailModal client={adminClient()} onClose={vi.fn()} />);
    expect(await screen.findByText("por pagar")).toBeInTheDocument();
    expect(screen.getByText("TX-3")).toBeInTheDocument();
    expect(screen.queryByText("TX-4")).not.toBeInTheDocument();
  });

  it("sin recargas lo dice en el ciclo y en la lista", async () => {
    respond([]);
    render(<ClientDetailModal client={adminClient()} onClose={vi.fn()} />);
    expect(await screen.findByText("Sin recargas registradas.")).toBeInTheDocument();
    expect(screen.getByText("Este cliente todavía no registra recargas.")).toBeInTheDocument();
    expect(screen.getByText("última recarga").nextElementSibling).toHaveTextContent("—");
  });

  it("si la consulta falla lo avisa", async () => {
    vi.mocked(getAdminTransactionsPage).mockRejectedValue(new Error("Sin conexión"));
    vi.mocked(getAdminClientDetail).mockResolvedValue({ ...adminClient(), platformSummary: [] });
    render(<ClientDetailModal client={adminClient()} onClose={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión");
    expect(screen.queryByText("Sin recargas registradas.")).not.toBeInTheDocument();
  });

  it("un fallo sin mensaje cae en el genérico", async () => {
    vi.mocked(getAdminTransactionsPage).mockRejectedValue("x");
    vi.mocked(getAdminClientDetail).mockRejectedValue("x");
    render(<ClientDetailModal client={adminClient()} onClose={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible consultar las recargas");
  });

  it("cerrar con Escape avisa a quien la abrió", async () => {
    respond([]);
    const onClose = vi.fn();
    render(<ClientDetailModal client={adminClient()} onClose={onClose} />);
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ClientDetailModal: saltar entre sucursales", () => {
  const company = { id: "e1", name: "Bogati", branches: 2 };
  const norte = adminClient({ id: "b1", name: "Bogati Norte", company });
  const sur = adminClient({ id: "b2", name: "Bogati Sur", company });

  it("una sucursal con hermanas ofrece cambiar a otra sin cerrar la ficha", async () => {
    respond([]);
    const onSelect = vi.fn();
    render(<ClientDetailModal client={norte} branches={[norte, sur]} onSelect={onSelect} onClose={vi.fn()} />);
    const nav = screen.getByRole("navigation", { name: "Sucursales de Bogati" });
    expect(within(nav).getByRole("button", { name: "Bogati Norte" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(nav).getByRole("button", { name: "Bogati Norte" }));
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.click(within(nav).getByRole("button", { name: "Bogati Sur" }));
    expect(onSelect).toHaveBeenCalledWith(sur);
  });

  it("al cambiar de sucursal vuelve a consultar con la nueva", async () => {
    respond([]);
    const { rerender } = render(<ClientDetailModal client={norte} branches={[norte, sur]} onSelect={vi.fn()} onClose={vi.fn()} />);
    rerender(<ClientDetailModal client={sur} branches={[norte, sur]} onSelect={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(getAdminClientDetail).toHaveBeenLastCalledWith("b2"));
    expect(screen.getByRole("heading", { name: "Bogati Sur" })).toBeInTheDocument();
  });

  it("sin hermanas o sin onSelect no hay selector", () => {
    respond([]);
    const { rerender } = render(<ClientDetailModal client={norte} branches={[norte]} onSelect={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    rerender(<ClientDetailModal client={norte} branches={[norte, sur]} onClose={vi.fn()} />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});
