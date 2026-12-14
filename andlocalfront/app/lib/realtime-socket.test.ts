import { beforeEach, describe, expect, it, vi } from "vitest";

/* Una sola conexión por pestaña que se abre con el primer oyente y se cierra
   con el último. socket.io-client se sustituye por un socket falso que deja
   disparar sus eventos; la sesión (auth-api) es el puerto. */
type Listener = (...args: unknown[]) => void;

function fakeSocket() {
  const handlers = new Map<string, Set<Listener>>();
  const managerHandlers = new Map<string, Listener>();
  const socket = {
    auth: {} as Record<string, unknown>,
    on: vi.fn((event: string, handler: Listener) => { if (!handlers.has(event)) handlers.set(event, new Set()); handlers.get(event)!.add(handler); return socket; }),
    off: vi.fn((event: string, handler: Listener) => { handlers.get(event)?.delete(handler); return socket; }),
    connect: vi.fn(),
    disconnect: vi.fn(),
    removeAllListeners: vi.fn(() => handlers.clear()),
    io: { on: vi.fn((event: string, handler: Listener) => { managerHandlers.set(event, handler); }), removeAllListeners: vi.fn(() => managerHandlers.clear()) },
    emit: (event: string, ...args: unknown[]) => { for (const handler of [...(handlers.get(event) ?? [])]) handler(...args); },
    emitManager: (event: string) => managerHandlers.get(event)?.(),
  };
  return socket;
}

const sockets: ReturnType<typeof fakeSocket>[] = [];
const io = vi.fn(() => { const socket = fakeSocket(); sockets.push(socket); return socket; });
const session = { token: null as string | null, refresh: vi.fn(async (): Promise<unknown> => ({ userId: "u1" })) };

vi.mock("socket.io-client", () => ({ io: (...args: unknown[]) => io(...(args as [])) }));
vi.mock("./auth-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth-api")>()),
  getAccessToken: () => session.token,
  refreshSession: () => session.refresh(),
}));

async function load() {
  vi.resetModules();
  return import("./realtime-socket");
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  sockets.length = 0;
  io.mockClear();
  session.token = "tok-1";
  session.refresh.mockReset();
  session.refresh.mockImplementation(async () => { session.token = "tok-nuevo"; return { userId: "u1" }; });
});

describe("conexión compartida", () => {
  it("con sesión, conecta por websocket al canal de transacciones con el token", async () => {
    const realtime = await load();
    realtime.subscribeRealtime("platforms:changed", vi.fn());
    expect(io).toHaveBeenCalledWith("http://localhost:3001/transactions", { autoConnect: false, transports: ["websocket"], auth: { accessToken: "tok-1" } });
    expect(sockets[0]!.connect).toHaveBeenCalledTimes(1);
    expect(session.refresh).not.toHaveBeenCalled();
  });

  it("varias pantallas comparten un solo socket", async () => {
    const realtime = await load();
    realtime.subscribeRealtime("a", vi.fn());
    realtime.subscribeRealtime("b", vi.fn());
    realtime.onRealtimeConnect(vi.fn());
    expect(io).toHaveBeenCalledTimes(1);
  });

  it("entrega los eventos al oyente hasta que deja de escuchar", async () => {
    const realtime = await load();
    const handler = vi.fn();
    const stop = realtime.subscribeRealtime<{ unread: number }>("notifications:changed", handler);
    sockets[0]!.emit("notifications:changed", { unread: 3 });
    expect(handler).toHaveBeenCalledWith({ unread: 3 });
    stop();
    sockets[0]!.emit("notifications:changed", { unread: 4 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("se cierra solo al irse el último oyente, y el siguiente abre otra", async () => {
    const realtime = await load();
    const stopA = realtime.subscribeRealtime("a", vi.fn());
    const stopConnect = realtime.onRealtimeConnect(vi.fn());
    stopA();
    expect(sockets[0]!.disconnect).not.toHaveBeenCalled();
    stopConnect();
    expect(sockets[0]!.removeAllListeners).toHaveBeenCalled();
    expect(sockets[0]!.io.removeAllListeners).toHaveBeenCalled();
    expect(sockets[0]!.disconnect).toHaveBeenCalledTimes(1);
    realtime.subscribeRealtime("a", vi.fn());
    expect(io).toHaveBeenCalledTimes(2);
  });

  it("cada conexión y reconexión avisa a quien quiere recuperar lo perdido", async () => {
    const realtime = await load();
    const onConnect = vi.fn();
    const stop = realtime.onRealtimeConnect(onConnect);
    realtime.subscribeRealtime("a", vi.fn());
    sockets[0]!.emit("connect");
    sockets[0]!.emit("connect");
    expect(onConnect).toHaveBeenCalledTimes(2);
    stop();
    sockets[0]!.emit("connect");
    expect(onConnect).toHaveBeenCalledTimes(2);
  });

  it("cada reintento lleva el token vigente", async () => {
    const realtime = await load();
    realtime.subscribeRealtime("a", vi.fn());
    session.token = "tok-2";
    sockets[0]!.emitManager("reconnect_attempt");
    expect(sockets[0]!.auth).toEqual({ accessToken: "tok-2" });
  });
});

describe("renovar la sesión del socket", () => {
  it("sin token, renueva la sesión antes de conectar", async () => {
    session.token = null;
    const realtime = await load();
    realtime.subscribeRealtime("a", vi.fn());
    expect(sockets[0]!.connect).not.toHaveBeenCalled();
    await flush();
    expect(session.refresh).toHaveBeenCalledTimes(1);
    expect(sockets[0]!.auth).toEqual({ accessToken: "tok-nuevo" });
    expect(sockets[0]!.connect).toHaveBeenCalledTimes(1);
  });

  it("si no hay sesión que renovar, no conecta", async () => {
    session.token = null;
    session.refresh.mockResolvedValue(null);
    const realtime = await load();
    realtime.subscribeRealtime("a", vi.fn());
    await flush();
    expect(sockets[0]!.connect).not.toHaveBeenCalled();
  });

  it("si la pantalla se fue mientras renovaba, no reconecta un socket cerrado", async () => {
    session.token = null;
    const realtime = await load();
    realtime.subscribeRealtime("a", vi.fn())();
    await flush();
    expect(sockets[0]!.connect).not.toHaveBeenCalled();
  });

  it("un error de conexión renueva y reconecta, una sola vez aunque lleguen varios", async () => {
    const realtime = await load();
    realtime.subscribeRealtime("a", vi.fn());
    sockets[0]!.emit("connect_error");
    sockets[0]!.emit("connect_error");
    await flush();
    expect(session.refresh).toHaveBeenCalledTimes(1);
    expect(sockets[0]!.connect).toHaveBeenCalledTimes(2);
  });

  it("si el servidor corta el socket se renueva; un corte de red lo reintenta socket.io", async () => {
    const realtime = await load();
    realtime.subscribeRealtime("a", vi.fn());
    sockets[0]!.emit("disconnect", "transport close");
    expect(session.refresh).not.toHaveBeenCalled();
    sockets[0]!.emit("disconnect", "io server disconnect");
    await flush();
    expect(session.refresh).toHaveBeenCalledTimes(1);
  });

  it("si renovar falla, se puede volver a intentar en el siguiente error", async () => {
    session.refresh.mockRejectedValueOnce(new Error("sin red"));
    const realtime = await load();
    realtime.subscribeRealtime("a", vi.fn());
    sockets[0]!.emit("connect_error");
    await flush();
    sockets[0]!.emit("connect_error");
    await flush();
    expect(session.refresh).toHaveBeenCalledTimes(2);
  });
});
