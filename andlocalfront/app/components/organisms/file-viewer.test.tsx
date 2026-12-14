import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FileViewer from "./file-viewer";

/* El visor de comprobantes y facturas. jsdom no tiene URL.createObjectURL ni
   mide nada: se simula la URL del blob y, donde importa el límite del
   arrastre, las medidas de la imagen y del escenario. */
const file = { url: "/api/v1/files/receipts/rc1/content", name: "comprobante.png" };
const image = (type = "image/png") => new Blob(["x"], { type });

beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:archivo"), revokeObjectURL: vi.fn() });
  /* jsdom solo captura punteros reales; los de fireEvent no existen para él. */
  vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => undefined);
});

function setup(content: Blob | Promise<Blob> = image(), onClose = vi.fn()) {
  const loadFile = vi.fn(() => (content instanceof Promise ? content : Promise.resolve(content)));
  const view = render(<FileViewer file={file} loadFile={loadFile} onClose={onClose} />);
  return { ...view, loadFile, onClose };
}

const percent = () => screen.getByText(/^\d+%$/).textContent;
const picture = () => screen.getByRole("img", { name: "comprobante.png" });
const stage = () => picture().parentElement!;

describe("FileViewer: abrir un archivo encima del detalle", () => {
  it("sin archivo no pinta nada", () => {
    render(<FileViewer file={null} loadFile={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("mientras carga lo dice; luego muestra la imagen con su descarga", async () => {
    let resolve: (blob: Blob) => void = () => undefined;
    const { loadFile } = setup(new Promise<Blob>((done) => { resolve = done; }));
    expect(screen.getByRole("dialog", { name: "Visor de comprobante.png" })).toBeInTheDocument();
    expect(loadFile).toHaveBeenCalledWith("/api/v1/files/receipts/rc1/content");
    expect(screen.getByText("Cargando archivo…")).toBeInTheDocument();
    await act(async () => resolve(image()));
    expect(picture()).toHaveAttribute("src", "blob:archivo");
    expect(screen.queryByText("Cargando archivo…")).not.toBeInTheDocument();
    const download = screen.getByRole("link", { name: "Descargar" });
    expect(download).toHaveAttribute("href", "blob:archivo");
    expect(download).toHaveAttribute("download", "comprobante.png");
  });

  it("abre en un portal sobre body, bloquea el scroll y pone el foco en cerrar", async () => {
    const { container } = setup();
    await screen.findByRole("img");
    expect(container).toBeEmptyDOMElement();
    expect(document.body.style.overflow).toBe("hidden");
    expect(screen.getByRole("button", { name: "Cerrar visor" })).toHaveFocus();
  });

  it("al cerrarse libera la URL del blob, devuelve el scroll y el foco", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { unmount } = setup();
    await screen.findByRole("img");
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:archivo");
    expect(document.body.style.overflow).toBe("");
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("si se cierra antes de cargar, no crea ninguna URL", async () => {
    let resolve: (blob: Blob) => void = () => undefined;
    const { unmount } = setup(new Promise<Blob>((done) => { resolve = done; }));
    unmount();
    await act(async () => resolve(image()));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it("si falla después de cerrarse, no avisa de nada", async () => {
    let reject: (reason: Error) => void = () => undefined;
    const { unmount } = setup(new Promise<Blob>((_, fail) => { reject = fail; }));
    unmount();
    await act(async () => reject(new Error("red")));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("si no se puede abrir, lo dice y «reintentar» lo vuelve a pedir", async () => {
    const loadFile = vi.fn().mockRejectedValueOnce(new Error("403")).mockResolvedValueOnce(image());
    render(<FileViewer file={file} loadFile={loadFile} onClose={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos abrir el archivo.");
    await userEvent.click(screen.getByRole("button", { name: "reintentar" }));
    expect(await screen.findByRole("img", { name: "comprobante.png" })).toBeInTheDocument();
    expect(loadFile).toHaveBeenCalledTimes(2);
  });

  it("un PDF usa el visor del navegador, sin herramientas de imagen", async () => {
    setup(image("application/pdf"));
    expect(await screen.findByTitle("comprobante.png")).toHaveAttribute("src", "blob:archivo");
    expect(screen.queryByRole("button", { name: "Acercar" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Descargar" })).toBeInTheDocument();
  });

  it("otro tipo de archivo no se previsualiza: se ofrece descargarlo", async () => {
    setup(image("application/zip"));
    expect(await screen.findByText("Este archivo no se puede previsualizar.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "descargar" })).toHaveAttribute("download", "comprobante.png");
  });

  it("en un PDF, las teclas de zoom y el arrastre no hacen nada", async () => {
    const { onClose } = setup(image("application/pdf"));
    const frame = await screen.findByTitle("comprobante.png");
    await userEvent.keyboard("+");
    fireEvent.pointerDown(frame.parentElement!, { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.doubleClick(frame.parentElement!);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument();
  });
});

describe("FileViewer: acercar, girar y ajustar una imagen", () => {
  it("empieza ajustada: alejar y ajustar van deshabilitados", async () => {
    setup();
    await screen.findByRole("img");
    expect(percent()).toBe("100%");
    expect(screen.getByRole("button", { name: "Alejar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Ajustar a la pantalla" })).toBeDisabled();
    expect(stage()).toHaveAttribute("data-zoomed", "false");
  });

  it("acercar sube de 1,5 en 1,5; alejar baja; ajustar vuelve al 100 %", async () => {
    setup();
    await screen.findByRole("img");
    await userEvent.click(screen.getByRole("button", { name: "Acercar" }));
    expect(percent()).toBe("150%");
    expect(stage()).toHaveAttribute("data-zoomed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Acercar" }));
    expect(percent()).toBe("225%");
    await userEvent.click(screen.getByRole("button", { name: "Alejar" }));
    expect(percent()).toBe("150%");
    await userEvent.click(screen.getByRole("button", { name: "Ajustar a la pantalla" }));
    expect(percent()).toBe("100%");
  });

  it("no pasa del 800 %: ahí acercar se deshabilita", async () => {
    setup();
    await screen.findByRole("img");
    for (let index = 0; index < 6; index++) await userEvent.click(screen.getByRole("button", { name: "Acercar" }));
    expect(percent()).toBe("800%");
    expect(screen.getByRole("button", { name: "Acercar" })).toBeDisabled();
  });

  it("girar suma 90° y ajustar lo deshace", async () => {
    setup();
    await screen.findByRole("img");
    await userEvent.click(screen.getByRole("button", { name: "Girar" }));
    expect(picture().style.transform).toBe("translate3d(0px, 0px, 0px) scale(1) rotate(90deg)");
    await userEvent.click(screen.getByRole("button", { name: "Ajustar a la pantalla" }));
    expect(picture().style.transform).toContain("rotate(0deg)");
  });

  it("teclado: + y = acercan, - aleja, 0 ajusta; otras teclas no hacen nada", async () => {
    setup();
    await screen.findByRole("img");
    await userEvent.keyboard("+");
    expect(percent()).toBe("150%");
    await userEvent.keyboard("=");
    expect(percent()).toBe("225%");
    await userEvent.keyboard("-");
    expect(percent()).toBe("150%");
    await userEvent.keyboard("a");
    expect(percent()).toBe("150%");
    await userEvent.keyboard("0");
    expect(percent()).toBe("100%");
  });

  it("la rueda acerca hacia el cursor; con Ctrl (pellizco del trackpad) más deprisa", async () => {
    setup();
    await screen.findByRole("img");
    fireEvent.wheel(stage(), { deltaY: -100, clientX: 0, clientY: 0 });
    expect(percent()).toBe("122%");
    fireEvent.wheel(stage(), { deltaY: -10, ctrlKey: true, clientX: 0, clientY: 0 });
    expect(percent()).toBe("135%");
  });

  it("doble clic acerca al 250 % y otro doble clic vuelve a ajustar, conservando el giro", async () => {
    setup();
    await screen.findByRole("img");
    await userEvent.click(screen.getByRole("button", { name: "Girar" }));
    fireEvent.doubleClick(stage(), { clientX: 0, clientY: 0 });
    expect(percent()).toBe("250%");
    fireEvent.doubleClick(stage(), { clientX: 0, clientY: 0 });
    expect(percent()).toBe("100%");
    expect(picture().style.transform).toContain("rotate(90deg)");
  });

  it("pellizcar con dos dedos acerca en proporción a la separación", async () => {
    setup();
    await screen.findByRole("img");
    fireEvent.pointerDown(stage(), { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerDown(stage(), { pointerId: 2, clientX: 100, clientY: 0 });
    fireEvent.pointerMove(stage(), { pointerId: 2, clientX: 200, clientY: 0 });
    expect(percent()).toBe("200%");
    fireEvent.pointerUp(stage(), { pointerId: 2 });
    fireEvent.pointerCancel(stage(), { pointerId: 1 });
    fireEvent.pointerMove(stage(), { pointerId: 1, clientX: 50, clientY: 0 });
    expect(percent()).toBe("200%");
  });

  it("ajustada, arrastrar con un dedo no mueve nada", async () => {
    setup();
    await screen.findByRole("img");
    fireEvent.pointerDown(stage(), { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(stage(), { pointerId: 1, clientX: 40, clientY: 40 });
    expect(picture().style.transform).toContain("translate3d(0px, 0px, 0px)");
  });

  it("pulsar el fondo cierra solo si la imagen está ajustada", async () => {
    const { onClose } = setup();
    await screen.findByRole("img");
    await userEvent.click(screen.getByRole("button", { name: "Acercar" }));
    fireEvent.mouseDown(stage());
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Alejar" }));
    fireEvent.mouseDown(picture());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(stage());
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("FileViewer: el límite del arrastre", () => {
  /* Imagen de 400×300 en un escenario de 400×300: al 150 % sobran 100 px a
     cada lado en horizontal y 75 en vertical. */
  beforeEach(() => {
    Object.defineProperty(HTMLImageElement.prototype, "offsetWidth", { configurable: true, get: () => 400 });
    Object.defineProperty(HTMLImageElement.prototype, "offsetHeight", { configurable: true, get: () => 300 });
    Object.defineProperty(HTMLDivElement.prototype, "clientWidth", { configurable: true, get: () => 400 });
    Object.defineProperty(HTMLDivElement.prototype, "clientHeight", { configurable: true, get: () => 300 });
  });
  afterEach(() => {
    for (const [proto, key] of [[HTMLImageElement.prototype, "offsetWidth"], [HTMLImageElement.prototype, "offsetHeight"], [HTMLDivElement.prototype, "clientWidth"], [HTMLDivElement.prototype, "clientHeight"]] as const) delete (proto as unknown as Record<string, unknown>)[key];
  });

  it("las flechas mueven la imagen 60 px sin sacarla de la vista", async () => {
    setup();
    await screen.findByRole("img");
    await userEvent.keyboard("+");
    await userEvent.keyboard("{ArrowLeft}");
    expect(picture().style.transform).toContain("translate3d(60px, 0px, 0px)");
    await userEvent.keyboard("{ArrowLeft}");
    expect(picture().style.transform).toContain("translate3d(100px, 0px, 0px)");
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(picture().style.transform).toContain("translate3d(-100px, 0px, 0px)");
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(picture().style.transform).toContain("translate3d(-100px, 75px, 0px)");
    await userEvent.keyboard("{ArrowDown}");
    expect(picture().style.transform).toContain("translate3d(-100px, 15px, 0px)");
  });

  it("girada 90°, ancho y alto se intercambian al calcular el límite", async () => {
    setup();
    await screen.findByRole("img");
    await userEvent.click(screen.getByRole("button", { name: "Girar" }));
    await userEvent.keyboard("+{ArrowLeft}{ArrowLeft}{ArrowUp}{ArrowUp}");
    /* Girada: 300×400 al 150 % = 450×600 → sobran 25 en horizontal y 150 en vertical. */
    expect(picture().style.transform).toContain("translate3d(25px, 120px, 0px)");
  });

  it("acercada, arrastrar con un dedo la mueve dentro del límite", async () => {
    setup();
    await screen.findByRole("img");
    await userEvent.click(screen.getByRole("button", { name: "Acercar" }));
    fireEvent.pointerDown(stage(), { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(stage(), { pointerId: 1, clientX: 30, clientY: 20 });
    expect(picture().style.transform).toContain("translate3d(30px, 20px, 0px)");
    fireEvent.pointerMove(stage(), { pointerId: 1, clientX: 500, clientY: 20 });
    expect(picture().style.transform).toContain("translate3d(100px, 20px, 0px)");
  });
});

describe("FileViewer: teclado y foco", () => {
  it("Escape cierra solo el visor, no lo que hay debajo", async () => {
    const below = vi.fn();
    window.addEventListener("keydown", below);
    const { onClose } = setup();
    await screen.findByRole("img");
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(below).not.toHaveBeenCalled();
    window.removeEventListener("keydown", below);
  });

  it("el botón de cerrar avisa de cerrar", async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Cerrar visor" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("el tabulador no sale del visor: del último vuelve al primero y al revés", async () => {
    setup();
    await screen.findByRole("img");
    const close = screen.getByRole("button", { name: "Cerrar visor" });
    expect(close).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Acercar" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(close).toHaveFocus();
  });

  it("en medio de la barra, el tabulador avanza normal sin escaparse a lo de debajo", async () => {
    const below = vi.fn();
    window.addEventListener("keydown", below);
    setup();
    await screen.findByRole("img");
    screen.getByRole("button", { name: "Acercar" }).focus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Girar" })).toHaveFocus();
    expect(below).not.toHaveBeenCalled();
    window.removeEventListener("keydown", below);
  });
});
