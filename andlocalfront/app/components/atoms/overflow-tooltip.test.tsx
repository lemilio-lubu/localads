import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OverflowTooltip from "./overflow-tooltip";

/* jsdom no maqueta: no hay medidas, ni elementFromPoint, ni hover. Cada prueba
   dice qué elemento está bajo el puntero, cuánto mide y cómo se recorta, y los
   relojes (rAF y el retraso de 350 ms) van con timers falsos. */

type Look = { textOverflow?: string; clamp?: string; scroll?: [number, number]; client?: [number, number]; rect?: Partial<DOMRect> };

let hover = true;
let underPointer: Element | null = null;
const looks = new Map<Element, Look>();

function rect(partial: Partial<DOMRect> = {}): DOMRect {
  const base = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, ...partial };
  return { ...base, toJSON: () => base } as DOMRect;
}

/* Le da a un elemento medidas y estilo de recorte. */
function shape(element: Element, look: Look) {
  looks.set(element, look);
  const [scrollWidth, scrollHeight] = look.scroll ?? [0, 0];
  const [clientWidth, clientHeight] = look.client ?? [0, 0];
  Object.defineProperties(element, {
    scrollWidth: { configurable: true, value: scrollWidth },
    scrollHeight: { configurable: true, value: scrollHeight },
    clientWidth: { configurable: true, value: clientWidth },
    clientHeight: { configurable: true, value: clientHeight },
  });
  element.getBoundingClientRect = () => rect(look.rect);
}

function mount(html: string) {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

function move(x = 10, y = 10, pointerType = "mouse") {
  fireEvent.pointerMove(document, { pointerType, clientX: x, clientY: y });
  act(() => { vi.advanceTimersToNextFrame(); });
}

const tooltip = () => document.body.querySelector<HTMLElement>(".tooltip");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  hover = true;
  underPointer = null;
  looks.clear();
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({ matches: hover, media: query } as MediaQueryList));
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: vi.fn(() => underPointer) });
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1000 });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element) => {
    const look = looks.get(element);
    if (!look) return real(element);
    return { textOverflow: look.textOverflow ?? "clip", getPropertyValue: (name: string) => (name === "-webkit-line-clamp" ? look.clamp ?? "" : "") } as unknown as CSSStyleDeclaration;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

/* Un correo recortado con elipsis, a 100 px del borde superior. */
function truncatedEmail(text = "ana.perez@comercialandina.com.ec") {
  const host = mount(`<span>${text}</span>`);
  const span = host.firstElementChild!;
  shape(span, { textOverflow: "ellipsis", scroll: [300, 20], client: [120, 20], rect: { left: 40, top: 100, bottom: 120, right: 160 } });
  return span;
}

describe("OverflowTooltip", () => {
  it("sobre un texto recortado, tras 350 ms muestra el texto completo encima y alineado a la izquierda", () => {
    render(<OverflowTooltip />);
    underPointer = truncatedEmail();
    move();
    act(() => { vi.advanceTimersByTime(349); });
    expect(tooltip()).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    const tip = tooltip()!;
    expect(tip).toHaveTextContent("ana.perez@comercialandina.com.ec");
    expect(tip).toHaveAttribute("aria-hidden", "true");
    expect(tip).toHaveAttribute("role", "presentation");
    expect(tip).toHaveAttribute("data-ready", "");
    /* El tooltip mide 0 en jsdom: arriba = 100 - 0 - 8. */
    expect(tip.style.top).toBe("92px");
    expect(tip.style.left).toBe("40px");
  });

  it("si arriba no cabe, va debajo; y nunca se sale por los lados", () => {
    render(<OverflowTooltip />);
    const host = mount("<span>Distribuidora Norte Cía. Ltda.</span>");
    const span = host.firstElementChild!;
    shape(span, { textOverflow: "ellipsis", scroll: [300, 20], client: [100, 20], rect: { left: 2000, top: 4, bottom: 24 } });
    underPointer = span;
    move();
    act(() => { vi.advanceTimersByTime(350); });
    const tip = tooltip()!;
    expect(tip.style.top).toBe("32px");
    expect(tip.style.left).toBe("992px");
  });

  it("un texto que cabe no lleva tooltip", () => {
    render(<OverflowTooltip />);
    const host = mount("<span>Ana</span>");
    shape(host.firstElementChild!, { textOverflow: "ellipsis", scroll: [30, 20], client: [30, 20] });
    underPointer = host.firstElementChild;
    move();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(tooltip()).toBeNull();
  });

  it("también detecta el recorte por líneas (-webkit-line-clamp)", () => {
    render(<OverflowTooltip />);
    const host = mount("<p>Una razón social larguísima en dos líneas</p>");
    shape(host.firstElementChild!, { clamp: "2", scroll: [100, 60], client: [100, 40], rect: { left: 10, top: 50 } });
    underPointer = host.firstElementChild;
    move();
    act(() => { vi.advanceTimersByTime(350); });
    expect(tooltip()).toHaveTextContent("Una razón social larguísima en dos líneas");
  });

  it("line-clamp en none o un elemento vacío no cuentan como recorte", () => {
    render(<OverflowTooltip />);
    const host = mount("<p>texto</p><p>   </p>");
    const [none, empty] = [...host.children];
    shape(none, { clamp: "none", scroll: [100, 60], client: [100, 40] });
    shape(empty, { textOverflow: "ellipsis", scroll: [300, 20], client: [10, 20] });
    underPointer = none;
    move();
    underPointer = empty;
    move(11, 11);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(tooltip()).toBeNull();
  });

  it("busca el recorte en los padres cercanos (hasta cuatro niveles)", () => {
    render(<OverflowTooltip />);
    const host = mount("<span id='t'><b><i>Comercial</i></b> Andina</span>");
    const span = host.querySelector("#t")!;
    shape(span, { textOverflow: "ellipsis", scroll: [300, 20], client: [100, 20], rect: { left: 10, top: 50 } });
    underPointer = host.querySelector("i");
    move();
    act(() => { vi.advanceTimersByTime(350); });
    expect(tooltip()).toHaveTextContent("Comercial Andina");
  });

  it("no duplica el tooltip nativo de un elemento con title", () => {
    render(<OverflowTooltip />);
    const host = mount("<span title='completo'>recortado</span>");
    shape(host.firstElementChild!, { textOverflow: "ellipsis", scroll: [300, 20], client: [100, 20] });
    underPointer = host.firstElementChild;
    move();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(tooltip()).toBeNull();
  });

  describe("bajo el botón que cubre la fila", () => {
    function row(withTitle = false) {
      const host = mount(`<div class="row"><span class="name"${withTitle ? " title='x'" : ""}>Bogati Sur S.A.</span><span class="amount">$ 10</span><button data-row-opener></button></div>`);
      const opener = host.querySelector("[data-row-opener]")!;
      shape(opener, { rect: { left: 0, top: 0, right: 500, bottom: 40 } });
      shape(host.querySelector(".name")!, { textOverflow: "ellipsis", scroll: [300, 20], client: [100, 20], rect: { left: 10, top: 50, right: 110, bottom: 70 } });
      shape(host.querySelector(".amount")!, { rect: { left: 200, top: 50, right: 260, bottom: 70 } });
      underPointer = opener;
      return host;
    }

    it("encuentra el texto recortado que hay debajo del puntero", () => {
      render(<OverflowTooltip />);
      row();
      move(50, 60);
      act(() => { vi.advanceTimersByTime(350); });
      expect(tooltip()).toHaveTextContent("Bogati Sur S.A.");
    });

    it("sin recorte debajo del puntero, nada", () => {
      render(<OverflowTooltip />);
      row();
      move(230, 60);
      act(() => { vi.advanceTimersByTime(1000); });
      expect(tooltip()).toBeNull();
    });

    it("si el texto de debajo ya tiene title, nada", () => {
      render(<OverflowTooltip />);
      row(true);
      move(50, 60);
      act(() => { vi.advanceTimersByTime(1000); });
      expect(tooltip()).toBeNull();
    });
  });

  it("de un recorte a otro el tooltip cambia al instante; al salir, desaparece", () => {
    render(<OverflowTooltip />);
    const first = truncatedEmail("primero@correo.com");
    const second = truncatedEmail("segundo@correo.com");
    underPointer = first;
    move();
    act(() => { vi.advanceTimersByTime(350); });
    expect(tooltip()).toHaveTextContent("primero@correo.com");
    underPointer = second;
    move(12, 12);
    expect(tooltip()).toHaveTextContent("segundo@correo.com");
    /* Mismo elemento: no cambia nada. */
    move(13, 13);
    expect(tooltip()).toHaveTextContent("segundo@correo.com");
    underPointer = null;
    move(14, 14);
    expect(tooltip()).toBeNull();
  });

  it("si el puntero se va antes del retraso, no llega a salir", () => {
    render(<OverflowTooltip />);
    underPointer = truncatedEmail();
    move();
    act(() => { vi.advanceTimersByTime(200); });
    underPointer = mount("<span>otra cosa</span>").firstElementChild;
    move(50, 50);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(tooltip()).toBeNull();
  });

  it("dos movimientos en el mismo cuadro solo miden una vez", () => {
    render(<OverflowTooltip />);
    underPointer = truncatedEmail();
    fireEvent.pointerMove(document, { pointerType: "mouse", clientX: 1, clientY: 1 });
    fireEvent.pointerMove(document, { pointerType: "mouse", clientX: 2, clientY: 2 });
    act(() => { vi.advanceTimersToNextFrame(); });
    expect(document.elementFromPoint).toHaveBeenCalledOnce();
    expect(document.elementFromPoint).toHaveBeenCalledWith(2, 2);
  });

  it("con táctil o lápiz no hace nada", () => {
    render(<OverflowTooltip />);
    underPointer = truncatedEmail();
    move(10, 10, "touch");
    move(10, 10, "pen");
    act(() => { vi.advanceTimersByTime(1000); });
    expect(document.elementFromPoint).not.toHaveBeenCalled();
    expect(tooltip()).toBeNull();
  });

  it("en un dispositivo sin hover ni siquiera escucha el puntero", () => {
    hover = false;
    const listen = vi.spyOn(document, "addEventListener");
    render(<OverflowTooltip />);
    expect(listen).not.toHaveBeenCalledWith("pointermove", expect.anything(), expect.anything());
    underPointer = truncatedEmail();
    move();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(tooltip()).toBeNull();
  });

  describe("se esconde", () => {
    function shown() {
      render(<OverflowTooltip />);
      underPointer = truncatedEmail();
      move();
      act(() => { vi.advanceTimersByTime(350); });
      expect(tooltip()).not.toBeNull();
    }

    it("con Escape, y no con otras teclas", () => {
      shown();
      fireEvent.keyDown(document, { key: "a" });
      expect(tooltip()).not.toBeNull();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(tooltip()).toBeNull();
    });

    it("al pulsar", () => {
      shown();
      fireEvent.pointerDown(document);
      expect(tooltip()).toBeNull();
    });

    it("al desplazar", () => {
      shown();
      fireEvent.scroll(window);
      expect(tooltip()).toBeNull();
    });

    it("al perder el foco la ventana", () => {
      shown();
      fireEvent.blur(window);
      expect(tooltip()).toBeNull();
    });

    it("cuando el puntero sale de la página", () => {
      shown();
      fireEvent.pointerLeave(document.documentElement);
      expect(tooltip()).toBeNull();
    });
  });

  it("al desmontarse deja de escuchar y cancela lo pendiente", () => {
    const remove = vi.spyOn(document, "removeEventListener");
    const removeWindow = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(<OverflowTooltip />);
    underPointer = truncatedEmail();
    fireEvent.pointerMove(document, { pointerType: "mouse", clientX: 1, clientY: 1 });
    unmount();
    expect(remove).toHaveBeenCalledWith("pointermove", expect.any(Function));
    expect(remove).toHaveBeenCalledWith("pointerdown", expect.any(Function));
    expect(remove).toHaveBeenCalledWith("keydown", expect.any(Function));
    expect(removeWindow).toHaveBeenCalledWith("scroll", expect.any(Function), { capture: true });
    expect(removeWindow).toHaveBeenCalledWith("blur", expect.any(Function));
    act(() => { vi.advanceTimersByTime(1000); });
    expect(document.elementFromPoint).not.toHaveBeenCalled();
  });
});
