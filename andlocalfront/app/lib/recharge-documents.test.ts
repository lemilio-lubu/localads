import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRechargeDocument, saveRechargeDocument } from "./recharge-documents";

/* jsdom no trae IndexedDB y el proyecto no tiene fake-indexeddb: aquí va un
   doble mínimo con la misma secuencia de eventos (upgradeneeded → success,
   complete/error/abort en la transacción). */
type Failure = "open" | "write" | "abort" | "read" | null;

function fakeIndexedDb(failure: Failure = null) {
  const rows = new Map<string, unknown>();
  const stores = new Set<string>();
  const created: string[] = [];
  const closed = vi.fn();
  const database = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => { stores.add(name); created.push(name); },
    close: closed,
    transaction: () => {
      const transaction: Record<string, unknown> = { error: new DOMException("fallo", "AbortError") };
      transaction.objectStore = () => ({
        put: (value: { id: string }) => {
          setTimeout(() => {
            if (failure === "write") (transaction.onerror as () => void)();
            else if (failure === "abort") (transaction.onabort as () => void)();
            else { rows.set(value.id, value); (transaction.oncomplete as () => void)(); }
          });
        },
        get: (id: string) => {
          const request: Record<string, unknown> = { error: new DOMException("lectura", "NotFoundError") };
          setTimeout(() => {
            if (failure === "read") (request.onerror as () => void)();
            else { request.result = rows.get(id); (request.onsuccess as () => void)(); }
          });
          return request;
        },
      });
      return transaction;
    },
  };
  const open = vi.fn(() => {
    const request: Record<string, unknown> = { result: database, error: new DOMException("sin permiso", "SecurityError") };
    setTimeout(() => {
      if (failure === "open") { (request.onerror as () => void)(); return; }
      (request.onupgradeneeded as () => void)();
      (request.onsuccess as () => void)();
    });
    return request;
  });
  Object.defineProperty(window, "indexedDB", { configurable: true, value: { open } });
  return { rows, created, closed, open };
}

describe("documentos de la recarga guardados en el navegador", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-10T15:00:00.000Z")); });
  afterEach(() => { vi.useRealTimers(); Reflect.deleteProperty(window, "indexedDB"); });

  it("guarda el archivo con su cuenta, tipo y fecha, y lo recupera", async () => {
    const db = fakeIndexedDb();
    const file = new File(["%PDF"], "factura.pdf", { type: "application/pdf" });
    await saveRechargeDocument("prepago", "invoice", file);
    expect(db.open).toHaveBeenCalledWith("andlocal-documents", 1);
    expect(db.created).toEqual(["recharge-documents"]);
    expect(db.closed).toHaveBeenCalledTimes(1);

    const saved = await getRechargeDocument("prepago", "invoice");
    expect(saved).toEqual({ id: "prepago:invoice", accountType: "prepago", kind: "invoice", file, name: "factura.pdf", type: "application/pdf", savedAt: "2026-12-10T15:00:00.000Z" });
    expect(db.closed).toHaveBeenCalledTimes(2);
    expect(db.created).toEqual(["recharge-documents"]);
  });

  it("cada cuenta y tipo tiene su propio hueco", async () => {
    fakeIndexedDb();
    await saveRechargeDocument("flex", "transfer", new File(["x"], "transferencia.png", { type: "image/png" }));
    expect(await getRechargeDocument("prepago", "transfer")).toBeUndefined();
    expect((await getRechargeDocument("flex", "transfer"))?.name).toBe("transferencia.png");
  });

  it("si el navegador no deja abrir la base, falla con su error", async () => {
    fakeIndexedDb("open");
    await expect(getRechargeDocument("prepago", "invoice")).rejects.toThrow("sin permiso");
  });

  it("si la escritura falla o se aborta, guardar falla", async () => {
    fakeIndexedDb("write");
    await expect(saveRechargeDocument("prepago", "invoice", new File(["x"], "a.pdf"))).rejects.toThrow("fallo");
    fakeIndexedDb("abort");
    await expect(saveRechargeDocument("prepago", "invoice", new File(["x"], "a.pdf"))).rejects.toThrow("fallo");
  });

  it("si la lectura falla, recuperar falla", async () => {
    fakeIndexedDb("read");
    await expect(getRechargeDocument("prepago", "invoice")).rejects.toThrow("lectura");
  });
});
