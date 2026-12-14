import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CopyCode from "./copy-code";

/* El nombre accesible junta código y estado sin espacio («AND-…copiar»):
   así lo calcula el navegador con un span y un small seguidos.
   jsdom no trae portapapeles: se pone uno falso en navigator. Se pulsa con
   fireEvent porque userEvent instala su propio portapapeles. */
const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});

afterEach(() => { vi.useRealTimers(); });

async function press(name: RegExp) {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
}

describe("CopyCode", () => {
  it("muestra el código con «copiar» y el código completo en el title", () => {
    render(<CopyCode code="AND-1A2B3C4D" />);
    const button = screen.getByRole("button", { name: "AND-1A2B3C4Dcopiar" });
    expect(button).toHaveAttribute("title", "AND-1A2B3C4D");
    expect(button).not.toHaveAttribute("data-state");
    expect(button).not.toHaveAttribute("data-mono");
    expect(button).not.toHaveAttribute("data-contained");
  });

  it("aplica tono, tamaño, monoespaciada y recorte", () => {
    render(<CopyCode code="4fbfb81d" tone="muted" size="body" mono contained />);
    const button = screen.getByRole("button", { name: /4fbfb81d/ });
    expect(button).toHaveAttribute("data-tone", "muted");
    expect(button).toHaveAttribute("data-size", "body");
    expect(button).toHaveAttribute("data-mono", "true");
    expect(button).toHaveAttribute("data-contained", "true");
  });

  it("al pulsar copia el código y dice «copiado» durante 2,4 s", async () => {
    render(<CopyCode code="AND-1A2B3C4D" />);
    await press(/AND-1A2B3C4D/);
    expect(writeText).toHaveBeenCalledWith("AND-1A2B3C4D");
    const button = screen.getByRole("button", { name: "AND-1A2B3C4Dcopiado" });
    expect(button).toHaveAttribute("data-state", "done");
    act(() => { vi.advanceTimersByTime(2399); });
    expect(button).toHaveTextContent("copiado");
    act(() => { vi.advanceTimersByTime(1); });
    expect(button).toHaveTextContent("copiar");
    expect(button).not.toHaveAttribute("data-state");
  });

  it("si copiar se niega, lo dice y deja el código seleccionado para copiarlo a mano", async () => {
    writeText.mockRejectedValue(new DOMException("denegado", "NotAllowedError"));
    const selectAllChildren = vi.fn();
    vi.spyOn(window, "getSelection").mockReturnValue({ selectAllChildren } as unknown as Selection);
    render(<CopyCode code="AND-1A2B3C4D" />);
    await press(/AND-1A2B3C4D/);
    const button = screen.getByRole("button", { name: "AND-1A2B3C4Dno se pudo" });
    expect(button).toHaveAttribute("data-state", "failed");
    expect(selectAllChildren).toHaveBeenCalledWith(screen.getByText("AND-1A2B3C4D"));
  });

  it("pulsar otra vez reinicia la cuenta de 2,4 s", async () => {
    render(<CopyCode code="X1" />);
    await press(/X1/);
    act(() => { vi.advanceTimersByTime(2000); });
    await press(/X1/);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByRole("button", { name: /X1/ })).toHaveTextContent("copiado");
  });

  it("si el botón pasa a mostrar otro código, el aviso no se arrastra", async () => {
    const { rerender } = render(<CopyCode code="X1" />);
    await press(/X1/);
    rerender(<CopyCode code="Y2" />);
    expect(screen.getByRole("button", { name: "Y2copiar" })).not.toHaveAttribute("data-state");
  });

  it("al desmontarse cancela el temporizador", async () => {
    const clear = vi.spyOn(window, "clearTimeout");
    const { unmount } = render(<CopyCode code="X1" />);
    await press(/X1/);
    clear.mockClear();
    unmount();
    expect(clear).toHaveBeenCalled();
  });
});
