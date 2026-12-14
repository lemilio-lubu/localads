import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import SlideToConfirm from "./slide-to-confirm";

/* jsdom no maqueta: la pista mide 300 px y el tirador 48, así que el recorrido
   es 300 − 48 − 12 = 240 px y confirma a partir de 216 (el 90 %). El
   ResizeObserver de verdad avisa al observar; aquí se hace igual. La animación
   de vuelta de motion no se comprueba: es visual. */
/* motion lee «prefers-reduced-motion» una sola vez por archivo y luego escucha
   sus cambios: se le da una consulta propia que la prueba puede cambiar. */
const reducedMotionQuery = { matches: false, media: "(prefers-reduced-motion)", listeners: [] as (() => void)[], addEventListener(_: string, listener: () => void) { this.listeners.push(listener); }, removeEventListener() {} };
const originalMatchMedia = window.matchMedia;
beforeAll(() => {
  window.matchMedia = ((query: string) => (query === "(prefers-reduced-motion)" ? reducedMotionQuery : originalMatchMedia(query))) as typeof window.matchMedia;
});
afterAll(() => { window.matchMedia = originalMatchMedia; });
function reducedMotion(matches: boolean) {
  reducedMotionQuery.matches = matches;
  reducedMotionQuery.listeners.forEach((listener) => listener());
}

const TRACK = 300;
const HANDLE = 48;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe() { this.callback([], this as unknown as ResizeObserver); }
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) { return this.classList.contains("track") ? TRACK : 0; });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) { return this.tagName === "BUTTON" ? HANDLE : 0; });
  vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllGlobals(); reducedMotion(false); });

function slide(handle: HTMLElement, distance: number, { pointerId = 1, end = "pointerUp" as "pointerUp" | "pointerCancel" } = {}) {
  act(() => {
    fireEvent.pointerDown(handle, { pointerId, clientX: 10 });
    fireEvent.pointerMove(handle, { pointerId, clientX: 10 + distance });
    fireEvent[end](handle, { pointerId, clientX: 10 + distance });
  });
}

describe("SlideToConfirm", () => {
  it("el tirador es un botón con nombre y la pista invita a deslizar", () => {
    const { container } = render(<SlideToConfirm disabled={false} sending={false} label="Confirmar el pago de $ 120,00" onConfirm={vi.fn()} />);
    const handle = screen.getByRole("button", { name: "Confirmar el pago de $ 120,00" });
    expect(handle).toBeEnabled();
    expect(screen.getByText("desliza para confirmar")).toHaveAttribute("aria-hidden", "true");
    expect(container.firstElementChild).toHaveAttribute("data-disabled", "false");
    expect(container.querySelector(".spin")).toBeNull();
  });

  it("enviando dice «procesando…» y el icono gira", () => {
    const { container } = render(<SlideToConfirm disabled sending label="Confirmar" onConfirm={vi.fn()} />);
    expect(screen.getByText("procesando…")).toBeInTheDocument();
    expect(container.querySelector(".spin")).not.toBeNull();
    expect(container.firstElementChild).toHaveAttribute("data-disabled", "true");
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeDisabled();
  });

  it("llevar el tirador hasta el final confirma", () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    slide(screen.getByRole("button", { name: "Confirmar" }), 230);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("pasarse del final cuenta como llegar al final", () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    slide(screen.getByRole("button", { name: "Confirmar" }), 900);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("soltar antes del 90 % no confirma (vuelve al inicio)", () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    const handle = screen.getByRole("button", { name: "Confirmar" });
    slide(handle, 200);
    slide(handle, -50);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("un arrastre cancelado por el sistema también se suelta sin confirmar si no llegó", () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    slide(screen.getByRole("button", { name: "Confirmar" }), 100, { end: "pointerCancel" });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("los movimientos de otro puntero no mueven el tirador", () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    const handle = screen.getByRole("button", { name: "Confirmar" });
    act(() => {
      fireEvent.pointerDown(handle, { pointerId: 1, clientX: 0 });
      fireEvent.pointerMove(handle, { pointerId: 2, clientX: 300 });
      fireEvent.pointerUp(handle, { pointerId: 2, clientX: 300 });
      fireEvent.pointerUp(handle, { pointerId: 1, clientX: 0 });
    });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("sin haber medido la pista (ancho 0) no confirma", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(0);
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    slide(screen.getByRole("button", { name: "Confirmar" }), 300);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("deshabilitado no se arrastra", () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled sending={false} label="Confirmar" onConfirm={onConfirm} />);
    slide(screen.getByRole("button", { name: "Confirmar" }), 300);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it.each([["Enter", "{Enter}"], ["espacio", " "]])("con teclado, %s sobre el tirador confirma", async (_, key) => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Confirmar" })).toHaveFocus();
    await userEvent.keyboard(key);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("otras teclas no confirman", async () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Confirmar" }), { key: "ArrowRight" });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("deshabilitado, el teclado tampoco confirma", () => {
    const onConfirm = vi.fn();
    render(<SlideToConfirm disabled sending={false} label="Confirmar" onConfirm={onConfirm} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Confirmar" }), { key: "Enter" });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("con movimiento reducido confirma igual y deja de observar al desmontarse", () => {
    reducedMotion(true);
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe() { this.callback([], this as unknown as ResizeObserver); }
      unobserve() {}
      disconnect = disconnect;
    });
    const onConfirm = vi.fn();
    const { rerender, unmount } = render(<SlideToConfirm disabled={false} sending label="Confirmar" onConfirm={onConfirm} />);
    const handle = screen.getByRole("button", { name: "Confirmar" });
    slide(handle, 100);
    slide(handle, 230);
    expect(onConfirm).toHaveBeenCalledOnce();
    rerender(<SlideToConfirm disabled={false} sending={false} label="Confirmar" onConfirm={onConfirm} />);
    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
