import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getNotifications, markAllNotificationsRead, markNotificationRead, type AppNotification, type NotificationPage } from "../../lib/notifications-api";
import { claimPushDevice } from "../../lib/push-device";
import { onRealtimeConnect, subscribeRealtime } from "../../lib/realtime-socket";
import NotificationBell from "./notification-bell";

/* La campana: el contador llega por el socket y el contenido se pide al abrir.
   Se sustituyen la API de avisos, el reclamo del dispositivo y el socket; la
   fecha se fija para que «hace 5 min» no dependa del reloj. */
vi.mock("../../lib/notifications-api", () => ({ getNotifications: vi.fn(), markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn() }));
vi.mock("../../lib/push-device", () => ({ claimPushDevice: vi.fn() }));
vi.mock("../../lib/realtime-socket", () => ({ subscribeRealtime: vi.fn(), onRealtimeConnect: vi.fn() }));

const NOW = new Date("2026-12-13T15:00:00.000Z");
function notice(overrides: Partial<AppNotification> = {}): AppNotification {
  return { id: "n1", type: "PAYMENT_APPROVED", title: "Pago aprobado", body: "Tu transferencia TX-1 fue aprobada.", linkPath: "/flex/facturas", entityType: null, entityId: null, clientId: "norte", branchName: null, readAt: null, createdAt: "2026-12-13T14:55:00.000Z", ...overrides };
}
const page = (items: AppNotification[], unread: number, nextCursor: string | null = null): NotificationPage => ({ items, unread, nextCursor });

let changed: ((event: { unread: number }) => void) | null = null;
let connected: (() => void) | null = null;
const stops = { changes: vi.fn(), connect: vi.fn() };
/* El router de next/navigation está sustituido en test/setup.ts y devuelve
   siempre el mismo objeto: se lee una vez fuera de React. */
const router = vi.mocked(useRouter)();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  changed = null; connected = null;
  vi.mocked(subscribeRealtime).mockReset().mockImplementation((_event, handler) => { changed = handler as typeof changed; return stops.changes; });
  vi.mocked(onRealtimeConnect).mockReset().mockImplementation((handler) => { connected = handler; return stops.connect; });
  vi.mocked(claimPushDevice).mockReset().mockResolvedValue(undefined);
  vi.mocked(getNotifications).mockReset().mockImplementation(async (options) => (options?.limit === 1 ? page([], 2) : page([notice(), notice({ id: "n2", title: "Recarga acreditada", readAt: "2026-12-12T15:00:00.000Z", linkPath: null, branchName: "Migo Sur", createdAt: "2026-12-12T15:00:00.000Z" })], 2)));
  vi.mocked(markNotificationRead).mockReset().mockResolvedValue({ unread: 1 });
  vi.mocked(markAllNotificationsRead).mockReset().mockResolvedValue({ unread: 0 });
  vi.mocked(router.push).mockReset();
});
afterEach(() => vi.useRealTimers());

async function setup() {
  const view = render(<div><p>fuera</p><NotificationBell /></div>);
  await act(async () => undefined);
  return view;
}
const bell = () => screen.getByRole("button", { name: /^Avisos/ });
const panel = () => screen.getByRole("dialog", { name: "Avisos" });
async function open() {
  await userEvent.click(bell());
  await act(async () => undefined);
}

describe("NotificationBell: el contador", () => {
  it("al montar reclama el dispositivo y pide solo el contador", async () => {
    await setup();
    expect(claimPushDevice).toHaveBeenCalledOnce();
    expect(getNotifications).toHaveBeenCalledWith({ limit: 1 });
    expect(bell()).toHaveAccessibleName("Avisos, 2 sin leer");
    expect(bell()).toHaveTextContent("2");
    expect(bell()).toHaveAttribute("aria-expanded", "false");
  });

  it("sin avisos sin leer, solo «Avisos» y sin globo", async () => {
    vi.mocked(getNotifications).mockResolvedValue(page([], 0));
    await setup();
    expect(bell()).toHaveAccessibleName("Avisos");
    expect(bell().querySelector(".badge")).toBeNull();
  });

  it("más de 99 se escribe 99+", async () => {
    vi.mocked(getNotifications).mockResolvedValue(page([], 150));
    await setup();
    expect(bell()).toHaveTextContent("99+");
    expect(bell()).toHaveAccessibleName("Avisos, 150 sin leer");
  });

  it("si el contador no llega, no rompe: queda en cero", async () => {
    vi.mocked(getNotifications).mockRejectedValue(new Error("caído"));
    await setup();
    expect(bell()).toHaveAccessibleName("Avisos");
  });

  it("el socket trae el contador nuevo; al reconectar se vuelve a pedir", async () => {
    await setup();
    expect(subscribeRealtime).toHaveBeenCalledWith("notifications:changed", expect.any(Function));
    act(() => changed?.({ unread: 7 }));
    expect(bell()).toHaveAccessibleName("Avisos, 7 sin leer");
    await act(async () => connected?.());
    expect(getNotifications).toHaveBeenCalledTimes(2);
    expect(bell()).toHaveAccessibleName("Avisos, 2 sin leer");
  });

  it("al desmontar se da de baja del socket", async () => {
    const { unmount } = await setup();
    unmount();
    expect(stops.changes).toHaveBeenCalled();
    expect(stops.connect).toHaveBeenCalled();
  });
});

describe("NotificationBell: el panel", () => {
  it("al abrir pide la primera página y la enseña; los no leídos se marcan", async () => {
    await setup();
    await open();
    expect(getNotifications).toHaveBeenLastCalledWith({ limit: 20 });
    expect(bell()).toHaveAttribute("aria-expanded", "true");
    const items = within(panel()).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByRole("button")).toHaveClass("unread");
    expect(items[0]).toHaveTextContent("Pago aprobadoTu transferencia TX-1 fue aprobada.hace 5 min · sin leer");
    expect(within(items[1]!).getByRole("button")).not.toHaveClass("unread");
    expect(items[1]).toHaveTextContent("Migo Sur · ayer");
    expect(within(panel()).getByRole("link", { name: "ajustes de avisos" })).toHaveAttribute("href", "/cuenta/avisos");
  });

  it("mientras carga lo dice; sin avisos, que no hay", async () => {
    let answer: (value: NotificationPage) => void = () => undefined;
    await setup();
    vi.mocked(getNotifications).mockReturnValue(new Promise((done) => { answer = done; }));
    await userEvent.click(bell());
    expect(within(panel()).getByText("Cargando avisos…")).toHaveAttribute("aria-busy", "true");
    await act(async () => answer(page([], 0)));
    expect(within(panel()).getByText("No tienes avisos todavía.")).toBeInTheDocument();
    expect(within(panel()).queryByRole("button", { name: "marcar todo como leído" })).not.toBeInTheDocument();
  });

  it("si la carga falla, el motivo y reintentar", async () => {
    await setup();
    vi.mocked(getNotifications).mockRejectedValueOnce(new Error("Sin conexión"));
    await open();
    const alert = within(panel()).getByRole("alert");
    expect(alert).toHaveTextContent("Sin conexión");
    await userEvent.click(within(alert).getByRole("button", { name: "reintentar" }));
    await act(async () => undefined);
    expect(within(panel()).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(panel()).getAllByRole("listitem")).toHaveLength(2);
  });

  it("un fallo sin mensaje usa el texto por defecto", async () => {
    await setup();
    vi.mocked(getNotifications).mockRejectedValueOnce("raro");
    await open();
    expect(within(panel()).getByRole("alert")).toHaveTextContent("No fue posible cargar tus avisos");
  });

  it("con el panel abierto, un aviso nuevo por el socket recarga la lista", async () => {
    await setup();
    await open();
    vi.mocked(getNotifications).mockResolvedValue(page([notice({ id: "n9", title: "Nuevo" })], 3));
    await act(async () => changed?.({ unread: 3 }));
    expect(within(panel()).getByText("Nuevo")).toBeInTheDocument();
  });

  it("con el panel cerrado, el socket solo cambia el contador", async () => {
    await setup();
    const calls = vi.mocked(getNotifications).mock.calls.length;
    await act(async () => changed?.({ unread: 3 }));
    expect(getNotifications).toHaveBeenCalledTimes(calls);
  });

  it("se ancla bajo la campana, también al cambiar el tamaño o hacer scroll", async () => {
    await setup();
    bell().getBoundingClientRect = () => ({ bottom: 64 }) as DOMRect;
    await open();
    expect(panel().style.getPropertyValue("--panel-anchor")).toBe("64px");
    bell().getBoundingClientRect = () => ({ bottom: 80 }) as DOMRect;
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(panel().style.getPropertyValue("--panel-anchor")).toBe("80px");
  });
});

describe("NotificationBell: abrir un aviso", () => {
  it("uno sin leer se marca leído (en pantalla y en el servidor) y lleva a su enlace", async () => {
    await setup();
    await open();
    await userEvent.click(screen.getByRole("button", { name: /Pago aprobado/ }));
    expect(markNotificationRead).toHaveBeenCalledWith("n1");
    expect(router.push).toHaveBeenCalledWith("/flex/facturas");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(bell()).toHaveAccessibleName("Avisos, 1 sin leer");
  });

  it("uno ya leído no se vuelve a marcar; sin enlace solo cierra", async () => {
    await setup();
    await open();
    await userEvent.click(screen.getByRole("button", { name: /Recarga acreditada/ }));
    expect(markNotificationRead).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each(["https://otro.sitio/robo", "//otro.sitio", "relativa"])("nunca saca de la app: «%s» no se sigue", async (linkPath) => {
    vi.mocked(getNotifications).mockResolvedValue(page([notice({ linkPath })], 1));
    await setup();
    await open();
    await userEvent.click(screen.getByRole("button", { name: /Pago aprobado/ }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("si marcarlo leído falla en el servidor, no rompe nada", async () => {
    vi.mocked(markNotificationRead).mockRejectedValue(new Error("x"));
    await setup();
    await open();
    await userEvent.click(screen.getByRole("button", { name: /Pago aprobado/ }));
    expect(router.push).toHaveBeenCalledWith("/flex/facturas");
  });

  it("tras abrir uno y volver a la campana, ese aviso ya sale leído", async () => {
    let answer: (value: { unread: number }) => void = () => undefined;
    vi.mocked(markNotificationRead).mockReturnValue(new Promise((done) => { answer = done; }));
    vi.mocked(getNotifications).mockImplementation(async (options) => (options?.limit === 1 ? page([], 2) : page([notice()], 1, "c2")));
    await setup();
    await open();
    vi.mocked(getNotifications).mockReturnValue(new Promise(() => undefined));
    await userEvent.click(screen.getByRole("button", { name: /Pago aprobado/ }));
    await userEvent.click(bell());
    expect(screen.getByRole("button", { name: /Pago aprobado/ })).not.toHaveClass("unread");
    await act(async () => answer({ unread: 0 }));
  });
});

describe("NotificationBell: marcar todo y ver anteriores", () => {
  it("«marcar todo como leído» lo pide al servidor y los quita de sin leer", async () => {
    await setup();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "marcar todo como leído" }));
    expect(markAllNotificationsRead).toHaveBeenCalledOnce();
    expect(within(panel()).getAllByRole("listitem").every((item) => !within(item).getByRole("button").classList.contains("unread"))).toBe(true);
    expect(bell()).toHaveAccessibleName("Avisos");
    expect(screen.queryByRole("button", { name: "marcar todo como leído" })).not.toBeInTheDocument();
  });

  it("si marcar todo falla, dice por qué", async () => {
    vi.mocked(markAllNotificationsRead).mockRejectedValueOnce(new Error("Sin permiso")).mockRejectedValueOnce("raro");
    await setup();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "marcar todo como leído" }));
    expect(within(panel()).getByRole("alert")).toHaveTextContent("Sin permiso");
    await userEvent.click(screen.getByRole("button", { name: "marcar todo como leído" }));
    expect(within(panel()).getByRole("alert")).toHaveTextContent("No fue posible marcar los avisos");
  });

  it("«ver anteriores» pide la página siguiente y la añade al final", async () => {
    vi.mocked(getNotifications).mockImplementation(async (options) => (options?.limit === 1 ? page([], 1) : options?.cursor ? page([notice({ id: "n3", title: "Antiguo", readAt: "2026-11-01T15:00:00.000Z", createdAt: "2026-11-01T15:00:00.000Z" })], 1) : page([notice()], 1, "c2")));
    await setup();
    await open();
    await userEvent.click(screen.getByRole("button", { name: "ver anteriores" }));
    await act(async () => undefined);
    expect(getNotifications).toHaveBeenLastCalledWith({ cursor: "c2", limit: 20 });
    expect(within(panel()).getAllByRole("listitem").map((item) => within(item).getByRole("strong", { hidden: true }).textContent)).toEqual(["Pago aprobado", "Antiguo"]);
    expect(within(panel()).getByText(/01\/11\/2026/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ver anteriores" })).not.toBeInTheDocument();
  });

  it("mientras trae la página siguiente, el botón dice cargando y no se puede pulsar", async () => {
    vi.mocked(getNotifications).mockImplementation(async (options) => (options?.limit === 1 ? page([], 1) : page([notice()], 1, "c2")));
    await setup();
    await open();
    vi.mocked(getNotifications).mockReturnValue(new Promise(() => undefined));
    await userEvent.click(screen.getByRole("button", { name: "ver anteriores" }));
    expect(screen.getByRole("button", { name: "cargando…" })).toBeDisabled();
  });

  it("si la página siguiente falla, lo dice y esconde «ver anteriores»", async () => {
    vi.mocked(getNotifications).mockImplementation(async (options) => (options?.limit === 1 ? page([], 1) : page([notice()], 1, "c2")));
    await setup();
    await open();
    vi.mocked(getNotifications).mockRejectedValueOnce(new Error("Sin conexión"));
    await userEvent.click(screen.getByRole("button", { name: "ver anteriores" }));
    expect(within(panel()).getByRole("alert")).toHaveTextContent("Sin conexión");
    expect(screen.queryByRole("button", { name: "ver anteriores" })).not.toBeInTheDocument();
  });

  it("un fallo sin mensaje en la página siguiente usa el texto por defecto", async () => {
    vi.mocked(getNotifications).mockImplementation(async (options) => (options?.limit === 1 ? page([], 1) : page([notice()], 1, "c2")));
    await setup();
    await open();
    vi.mocked(getNotifications).mockRejectedValueOnce("raro");
    await userEvent.click(screen.getByRole("button", { name: "ver anteriores" }));
    expect(within(panel()).getByRole("alert")).toHaveTextContent("No fue posible cargar tus avisos");
  });
});

describe("NotificationBell: cerrar", () => {
  it("Escape cierra y devuelve el foco a la campana; otras teclas no", async () => {
    await setup();
    await open();
    await userEvent.keyboard("a");
    expect(panel()).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(bell()).toHaveFocus();
    expect(bell()).toHaveAttribute("aria-expanded", "false");
  });

  it("pulsar fuera cierra; pulsar dentro no", async () => {
    await setup();
    await open();
    await userEvent.click(within(panel()).getByRole("heading", { name: "Avisos" }));
    expect(panel()).toBeInTheDocument();
    await userEvent.click(screen.getByText("fuera"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("la campana alterna; cerrar no vuelve a pedir la lista", async () => {
    await setup();
    await open();
    const calls = vi.mocked(getNotifications).mock.calls.length;
    await userEvent.click(bell());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(getNotifications).toHaveBeenCalledTimes(calls);
  });

  it("«ajustes de avisos» cierra el panel", async () => {
    await setup();
    await open();
    /* jsdom no navega: se corta la navegación del enlace, que no es lo que se prueba. */
    const stay = (event: Event) => event.preventDefault();
    window.addEventListener("click", stay);
    await userEvent.click(screen.getByRole("link", { name: "ajustes de avisos" }));
    window.removeEventListener("click", stay);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
