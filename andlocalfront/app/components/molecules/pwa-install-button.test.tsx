import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* El componente recuerda en memoria del módulo que la app ya se instaló, así
   que cada prueba lo importa de nuevo (vi.resetModules). Del navegador se
   simulan: el modo standalone (matchMedia), el aviso de instalación de
   Chrome (beforeinstallprompt), el service worker y <dialog>.showModal, que
   jsdom no trae. El localStorage de jsdom no llega en esta versión de Node
   (Node trae el suyo, vacío sin archivo): se pone uno en memoria. */
const storageKey = "andlocal-pwa-installed";

let standalone: { matches: boolean; listeners: (() => void)[] };
const register = vi.fn<(url: string, options: RegistrationOptions) => Promise<unknown>>();

async function load() {
  vi.resetModules();
  return (await import("./pwa-install-button")).default;
}

function setNavigator(property: string, value: unknown) {
  Object.defineProperty(navigator, property, { configurable: true, value });
}

/* El aviso nativo de instalación que Chrome guarda hasta que se pide. */
function installPrompt(outcome: "accepted" | "dismissed" | Error) {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> };
  event.prompt = vi.fn(() => (outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve()));
  event.userChoice = outcome instanceof Error ? new Promise(() => undefined) : Promise.resolve({ outcome, platform: "web" });
  act(() => { window.dispatchEvent(event); });
  return event;
}

class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string) { return this.items.get(key) ?? null; }
  setItem(key: string, value: string) { this.items.set(key, String(value)); }
  removeItem(key: string) { this.items.delete(key); }
  clear() { this.items.clear(); }
}

beforeEach(() => {
  Object.defineProperty(window, "localStorage", { configurable: true, value: new MemoryStorage() });
  standalone = { matches: false, listeners: [] };
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) => (query === "(display-mode: standalone)"
    ? { matches: standalone.matches, media: query, addEventListener: (_: string, listener: () => void) => standalone.listeners.push(listener), removeEventListener: vi.fn() }
    : { matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  register.mockReset().mockResolvedValue({});
  setNavigator("serviceWorker", { register });
  setNavigator("userAgent", "Mozilla/5.0 (X11; Linux x86_64) Chrome/140");
  setNavigator("platform", "Linux x86_64");
  setNavigator("maxTouchPoints", 0);
  setNavigator("standalone", undefined);
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute("open"); });
});

afterEach(() => {
  for (const property of ["serviceWorker", "userAgent", "platform", "maxTouchPoints", "standalone"]) delete (navigator as unknown as Record<string, unknown>)[property];
});

const installButton = () => screen.queryByRole("button", { name: "Instalar" });

describe("PwaInstallButton", () => {
  it("sin instalar, muestra «Instalar» y registra el service worker", async () => {
    const PwaInstallButton = await load();
    render(<PwaInstallButton className="mio" />);
    expect(installButton()).toHaveClass("trigger", "mio");
    expect(installButton()).not.toHaveClass("compact");
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
  });

  it("compacto lleva su clase; si el registro del service worker falla, no rompe nada", async () => {
    register.mockRejectedValue(new Error("sin https"));
    const PwaInstallButton = await load();
    render(<PwaInstallButton compact />);
    expect(installButton()).toHaveClass("compact");
  });

  it("sin service worker en el navegador, sigue funcionando", async () => {
    delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    const PwaInstallButton = await load();
    render(<PwaInstallButton />);
    expect(installButton()).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
  });

  describe("ya instalada, no se pinta", () => {
    it("si se guardó que se instaló", async () => {
      window.localStorage.setItem(storageKey, "true");
      const PwaInstallButton = await load();
      const { container } = render(<PwaInstallButton />);
      expect(container).toBeEmptyDOMElement();
    });

    it("si se abre como app (display-mode standalone)", async () => {
      standalone.matches = true;
      const PwaInstallButton = await load();
      const { container } = render(<PwaInstallButton />);
      expect(container).toBeEmptyDOMElement();
      /* Y lo recuerda para la próxima vez. */
      expect(window.localStorage.getItem(storageKey)).toBe("true");
    });

    it("si Safari dice que está en la pantalla de inicio (navigator.standalone)", async () => {
      setNavigator("standalone", true);
      const PwaInstallButton = await load();
      const { container } = render(<PwaInstallButton />);
      expect(container).toBeEmptyDOMElement();
    });
  });

  it("si el almacenamiento falla, decide con lo demás", async () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    const PwaInstallButton = await load();
    render(<PwaInstallButton />);
    expect(installButton()).toBeInTheDocument();
    await userEvent.click(installButton()!);
    await userEvent.click(screen.getByRole("button", { name: "Ya la instalé" }));
    /* Sin almacenamiento, la memoria del módulo basta para esconderlo. */
    expect(installButton()).toBeNull();
  });

  describe("sin aviso nativo del navegador, explica cómo instalarla", () => {
    it("en un navegador de escritorio o Android: el menú del navegador", async () => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      await userEvent.click(installButton()!);
      const dialog = screen.getByRole("dialog", { name: "Instala la app" });
      expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
      expect(dialog).toHaveTextContent("Abre el menú de tu navegador y elige Instalar app o Añadir a pantalla principal.");
      expect(screen.queryByRole("list")).toBeNull();
    });

    it("en iPhone: los dos pasos de Safari", async () => {
      setNavigator("userAgent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari");
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      await userEvent.click(installButton()!);
      const steps = screen.getAllByRole("listitem");
      expect(steps).toHaveLength(2);
      expect(steps[0]).toHaveTextContent("Toca Compartir en Safari.");
      expect(steps[1]).toHaveTextContent("Elige Añadir a pantalla de inicio y confirma.");
    });

    it("en iPad, que se presenta como Mac con pantalla táctil: también Safari", async () => {
      setNavigator("userAgent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari");
      setNavigator("platform", "MacIntel");
      setNavigator("maxTouchPoints", 5);
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      await userEvent.click(installButton()!);
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
    });

    it("un Mac de verdad (sin pantalla táctil) recibe la ayuda general", async () => {
      setNavigator("platform", "MacIntel");
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      await userEvent.click(installButton()!);
      expect(screen.queryByRole("list")).toBeNull();
    });

    it.each([["la ×", 0], ["«Cerrar»", 1]])("%s cierra la ayuda sin dar la app por instalada", async (_, index) => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      await userEvent.click(installButton()!);
      await userEvent.click(screen.getAllByRole("button", { name: "Cerrar" })[index]!);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(installButton()).toBeInTheDocument();
      expect(window.localStorage.getItem(storageKey)).toBeNull();
    });

    it("Escape (cancel del diálogo) también la cierra", async () => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      await userEvent.click(installButton()!);
      fireEvent(screen.getByRole("dialog"), new Event("cancel"));
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("«Ya la instalé» lo recuerda y esconde el botón", async () => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      await userEvent.click(installButton()!);
      await userEvent.click(screen.getByRole("button", { name: "Ya la instalé" }));
      expect(window.localStorage.getItem(storageKey)).toBe("true");
      expect(installButton()).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  describe("con el aviso nativo del navegador", () => {
    it("lo guarda (sin que el navegador lo muestre solo) y lo abre al pulsar; si se acepta, desaparece", async () => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      const event = installPrompt("accepted");
      expect(event.defaultPrevented).toBe(true);
      await userEvent.click(installButton()!);
      expect(event.prompt).toHaveBeenCalledOnce();
      expect(installButton()).toBeNull();
      expect(window.localStorage.getItem(storageKey)).toBe("true");
    });

    it("si se rechaza, el botón sigue y el aviso ya no sirve: el siguiente clic da la ayuda", async () => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      const event = installPrompt("dismissed");
      await userEvent.click(installButton()!);
      expect(event.prompt).toHaveBeenCalledOnce();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(installButton()).toBeInTheDocument();
      await userEvent.click(installButton()!);
      expect(event.prompt).toHaveBeenCalledOnce();
      expect(screen.getByRole("dialog", { name: "Instala la app" })).toBeInTheDocument();
    });

    it("si el aviso falla, muestra la ayuda", async () => {
      setNavigator("userAgent", "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)");
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      installPrompt(new Error("ya usado"));
      await userEvent.click(installButton()!);
      expect(await screen.findByRole("dialog", { name: "Instala la app" })).toBeInTheDocument();
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
    });

    it("si un fallo llega en un Mac sin pantalla táctil, la ayuda es la general", async () => {
      setNavigator("platform", "MacIntel");
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      installPrompt(new Error("ya usado"));
      await userEvent.click(installButton()!);
      await screen.findByRole("dialog");
      expect(screen.queryByRole("list")).toBeNull();
    });
  });

  describe("se entera de que se instaló por fuera", () => {
    it("por el evento appinstalled del navegador", async () => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      installPrompt("accepted");
      act(() => { window.dispatchEvent(new Event("appinstalled")); });
      expect(installButton()).toBeNull();
      expect(window.localStorage.getItem(storageKey)).toBe("true");
    });

    it("desde otra pestaña (evento storage con su clave); otras claves no cuentan", async () => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      window.localStorage.setItem("otra", "x");
      act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "otra" })); });
      expect(installButton()).toBeInTheDocument();
      window.localStorage.setItem(storageKey, "true");
      act(() => { window.dispatchEvent(new StorageEvent("storage", { key: storageKey })); });
      expect(installButton()).toBeNull();
    });

    it("al pasar a modo app", async () => {
      const PwaInstallButton = await load();
      render(<PwaInstallButton />);
      standalone.matches = true;
      act(() => { standalone.listeners.forEach((listener) => listener()); });
      expect(installButton()).toBeNull();
    });
  });

  it("al desmontarse deja de escuchar al navegador", async () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const PwaInstallButton = await load();
    const { unmount } = render(<PwaInstallButton />);
    unmount();
    const events = remove.mock.calls.map(([name]) => name);
    expect(events).toEqual(expect.arrayContaining(["beforeinstallprompt", "appinstalled", "and-pwa-installed", "storage"]));
  });
});
