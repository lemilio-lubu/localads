import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deletePushSubscription, savePushSubscription } from "./push-api";
import { claimPushDevice, currentPushState, disablePush, enablePush, isIosWithoutInstall, releasePushDevice } from "./push-device";

/* jsdom no trae service workers ni push: se instala un doble del navegador
   con lo justo (permiso, registro y suscripción). La API es el puerto. */
vi.mock("./push-api", () => ({ savePushSubscription: vi.fn(async () => undefined), deletePushSubscription: vi.fn(async () => undefined) }));

type Permission = NotificationPermission;

function browser(options: { permission?: Permission; requested?: Permission; existing?: boolean; registered?: boolean } = {}) {
  const subscription = { endpoint: "https://push/1", toJSON: () => ({ endpoint: "https://push/1", keys: { p256dh: "p", auth: "a" } }), unsubscribe: vi.fn(async () => true) };
  const pushManager = { getSubscription: vi.fn(async () => (options.existing ? subscription : null)), subscribe: vi.fn(async () => subscription) };
  const worker = { pushManager };
  const serviceWorker = {
    register: vi.fn(async () => worker),
    ready: Promise.resolve(worker),
    getRegistration: vi.fn(async () => (options.registered === false ? undefined : worker)),
  };
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: serviceWorker });
  Object.assign(window, {
    PushManager: class {},
    Notification: { permission: options.permission ?? "default", requestPermission: vi.fn(async () => options.requested ?? "granted") },
  });
  return { subscription, pushManager, serviceWorker, Notification: (window as unknown as { Notification: { requestPermission: ReturnType<typeof vi.fn> } }).Notification };
}

function unsupported() {
  Reflect.deleteProperty(navigator, "serviceWorker");
  Reflect.deleteProperty(window, "PushManager");
  Reflect.deleteProperty(window, "Notification");
}

beforeEach(() => { vi.clearAllMocks(); unsupported(); });
afterEach(() => unsupported());

describe("estado del push en este navegador", () => {
  it("sin service worker ni push, no está disponible", async () => {
    expect(await currentPushState()).toBe("unsupported");
    expect(await enablePush("clave")).toBe("unsupported");
  });

  it("bloqueado por el usuario", async () => {
    browser({ permission: "denied" });
    expect(await currentPushState()).toBe("denied");
  });

  it("activado solo con permiso y suscripción", async () => {
    browser({ permission: "granted", existing: true });
    expect(await currentPushState()).toBe("on");
  });

  it("con permiso pero sin suscripción, o sin registro, está apagado", async () => {
    browser({ permission: "granted", existing: false });
    expect(await currentPushState()).toBe("off");
    browser({ permission: "granted", registered: false });
    expect(await currentPushState()).toBe("off");
    browser({ permission: "default", existing: true });
    expect(await currentPushState()).toBe("off");
  });
});

describe("activar el push", () => {
  it("pide permiso, registra el worker, se suscribe con la clave en bytes y la guarda", async () => {
    const fake = browser({ requested: "granted" });
    expect(await enablePush("AQID_-8")).toBe("on");
    expect(fake.serviceWorker.register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
    const [{ applicationServerKey, userVisibleOnly }] = fake.pushManager.subscribe.mock.calls[0] as unknown as [{ applicationServerKey: Uint8Array; userVisibleOnly: boolean }];
    expect(userVisibleOnly).toBe(true);
    expect([...applicationServerKey]).toEqual([1, 2, 3, 255, 239]);
    expect(savePushSubscription).toHaveBeenCalledWith({ endpoint: "https://push/1", keys: { p256dh: "p", auth: "a" } });
  });

  it("si ya había suscripción, la reutiliza y la reenvía a esta sesión", async () => {
    const fake = browser({ requested: "granted", existing: true });
    expect(await enablePush("AQID")).toBe("on");
    expect(fake.pushManager.subscribe).not.toHaveBeenCalled();
    expect(savePushSubscription).toHaveBeenCalledTimes(1);
  });

  it("si lo deniega queda bloqueado; si cierra el aviso, apagado", async () => {
    browser({ requested: "denied" });
    expect(await enablePush("AQID")).toBe("denied");
    browser({ requested: "default" });
    expect(await enablePush("AQID")).toBe("off");
    expect(savePushSubscription).not.toHaveBeenCalled();
  });
});

describe("al entrar y al salir", () => {
  it("al entrar, el dispositivo con permiso pasa al usuario de la sesión", async () => {
    browser({ permission: "granted", existing: true });
    await claimPushDevice();
    expect(savePushSubscription).toHaveBeenCalledWith({ endpoint: "https://push/1", keys: { p256dh: "p", auth: "a" } });
  });

  it("sin permiso, sin suscripción o sin soporte no hace nada", async () => {
    await claimPushDevice();
    browser({ permission: "default", existing: true });
    await claimPushDevice();
    browser({ permission: "granted", existing: false });
    await claimPushDevice();
    expect(savePushSubscription).not.toHaveBeenCalled();
  });

  it("si reclamar falla, no se nota", async () => {
    browser({ permission: "granted", existing: true });
    vi.mocked(savePushSubscription).mockRejectedValueOnce(new Error("sin red"));
    await expect(claimPushDevice()).resolves.toBeUndefined();
  });

  it("apagar borra la suscripción en el servidor y en el navegador", async () => {
    const fake = browser({ permission: "granted", existing: true });
    expect(await disablePush()).toBe("off");
    expect(deletePushSubscription).toHaveBeenCalledWith("https://push/1");
    expect(fake.subscription.unsubscribe).toHaveBeenCalled();
  });

  it("apagar sin suscripción no llama a la API", async () => {
    browser({ permission: "granted", existing: false });
    expect(await disablePush()).toBe("off");
    expect(deletePushSubscription).not.toHaveBeenCalled();
  });

  it("al cerrar sesión libera el dispositivo y nunca falla", async () => {
    await releasePushDevice();
    expect(deletePushSubscription).not.toHaveBeenCalled();
    browser({ permission: "granted", existing: true });
    vi.mocked(deletePushSubscription).mockRejectedValueOnce(new Error("sesión vencida"));
    await expect(releasePushDevice()).resolves.toBeUndefined();
    expect(deletePushSubscription).toHaveBeenCalledWith("https://push/1");
  });
});

describe("iPhone sin la app instalada", () => {
  const agent = (userAgent: string, platform = "iPhone", maxTouchPoints = 5) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
    vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: maxTouchPoints });
  };
  const standalone = (matches: boolean) => vi.spyOn(window, "matchMedia").mockReturnValue({ matches } as MediaQueryList);

  it("un iPhone en el navegador no tiene push", () => {
    agent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)");
    standalone(false);
    expect(isIosWithoutInstall()).toBe(true);
  });

  it("instalado en la pantalla de inicio sí lo tiene", () => {
    agent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)");
    standalone(true);
    expect(isIosWithoutInstall()).toBe(false);
  });

  it("un iPad que se presenta como Mac se reconoce por el táctil", () => {
    agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5);
    standalone(false);
    expect(isIosWithoutInstall()).toBe(true);
  });

  it("un Mac de verdad no es iPhone", () => {
    agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0);
    standalone(false);
    expect(isIosWithoutInstall()).toBe(false);
  });
});
