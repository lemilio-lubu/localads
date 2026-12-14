import { afterEach, describe, expect, it, vi } from "vitest";
import { createAttemptKeys, newIdempotencyKey } from "./idempotency";

/* Una clave por intento: el reintento de la misma recarga reutiliza la clave
   para que el servidor no cree una segunda. */
describe("claves de idempotencia", () => {
  afterEach(() => vi.useRealTimers());

  it("la clave lleva el origen web, la hora y un UUID", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T15:00:00.000Z"));
    vi.spyOn(crypto, "randomUUID").mockReturnValue("11111111-2222-3333-4444-555555555555");
    expect(newIdempotencyKey()).toBe(`web-${Date.parse("2026-12-10T15:00:00.000Z")}-11111111-2222-3333-4444-555555555555`);
  });

  it("dos claves nuevas nunca coinciden", () => {
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });

  it("la misma firma reutiliza la clave; otra firma genera otra", () => {
    const keys = createAttemptKeys();
    const first = keys.keyFor("a1|50.00|comprobante.pdf");
    expect(keys.keyFor("a1|50.00|comprobante.pdf")).toBe(first);
    const other = keys.keyFor("a1|60.00|comprobante.pdf");
    expect(other).not.toBe(first);
    expect(keys.keyFor("a1|50.00|comprobante.pdf")).not.toBe(first);
  });

  it("tras terminar bien, la siguiente recarga idéntica lleva clave nueva", () => {
    const keys = createAttemptKeys();
    const first = keys.keyFor("misma");
    keys.settle();
    expect(keys.keyFor("misma")).not.toBe(first);
  });
});
