import { afterEach, describe, expect, it, vi } from "vitest";
import { readSession, writeSession } from "./session-storage";

/* Si el navegador bloquea los datos del sitio, sessionStorage lanza
   SecurityError: la pantalla no debe caerse por eso. */
describe("sessionStorage sin sorpresas", () => {
  afterEach(() => { vi.restoreAllMocks(); window.sessionStorage.clear(); });

  it("guarda y lee un valor", () => {
    writeSession("conteo", "3");
    expect(readSession("conteo")).toBe("3");
    expect(readSession("otra")).toBeNull();
  });

  it("si el navegador bloquea el almacenamiento, leer da null y escribir no lanza", () => {
    const blocked = () => { throw new DOMException("bloqueado", "SecurityError"); };
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(blocked);
    expect(readSession("conteo")).toBeNull();
    expect(() => writeSession("conteo", "3")).not.toThrow();
  });
});
