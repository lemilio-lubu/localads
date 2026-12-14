import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadTeamPaymentDocuments } from "./admin-recharges-api";
import { attachmentName } from "./auth-api";
import { downloadPaymentDocuments } from "./recharges-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

const zip = (disposition: string | null) => new Response(new Blob(["PK"]), { status: 200, headers: disposition ? { "Content-Disposition": disposition } : {} });

describe("descargar los documentos de un pago", () => {
  let clicked: HTMLAnchorElement[];
  const revoke = vi.fn();

  beforeEach(() => {
    clicked = [];
    revoke.mockReset();
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:local/zip"), revokeObjectURL: revoke });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this); });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("el cliente pide su ruta sin caché y guarda el archivo con el nombre del servidor", async () => {
    vi.useFakeTimers();
    const api = spyApi(zip("attachment; filename*=UTF-8''pago-TX-%C3%B1.zip"));
    await downloadPaymentDocuments("rc/1", "TX-1");
    expect(api.last()).toMatchObject({ url: "/api/v1/me/payments/rc%2F1/documents", cache: "no-store" });
    expect(api.last().headers.get("Authorization")).toMatch(/^Bearer /);
    expect(clicked).toHaveLength(1);
    expect(clicked[0]).toMatchObject({ download: "pago-TX-ñ.zip" });
    expect(clicked[0]!.href).toBe("blob:local/zip");
    vi.advanceTimersByTime(60_000);
    expect(revoke).toHaveBeenCalledWith("blob:local/zip");
  });

  it("el equipo pide la suya; sin nombre del servidor usa el del código del pago", async () => {
    const api = spyApi(zip(null));
    await downloadTeamPaymentDocuments("rc1", "TX-9");
    expect(api.last().url).toBe("/api/v1/admin/payments/rc1/documents");
    expect(clicked[0]).toMatchObject({ download: "pago-TX-9.zip" });
  });

  it("con sucursal elegida la pide en ?clientId", async () => {
    const api = spyApi(zip(null));
    await downloadPaymentDocuments("rc1", "TX-1", "sur id");
    expect(api.last().url).toBe("/api/v1/me/payments/rc1/documents?clientId=sur%20id");
  });

  it("si el servidor la niega, falla con su mensaje y su código, y no descarga nada", async () => {
    spyApi(jsonResponse({ code: "PAYMENT_WITHOUT_INVOICES", message: "Este pago todavía no tiene facturas emitidas" }, 409));
    await expect(downloadPaymentDocuments("rc1", "TX-1")).rejects.toMatchObject({ message: "Este pago todavía no tiene facturas emitidas", code: "PAYMENT_WITHOUT_INVOICES" });
    expect(clicked).toHaveLength(0);
  });

  it("sin cuerpo legible dice que no se pudo preparar", async () => {
    spyApi(new Response("caído", { status: 502 }));
    await expect(downloadTeamPaymentDocuments("rc1", "TX-1")).rejects.toMatchObject({ message: "No fue posible preparar la descarga", code: null });
  });

  it("lee el nombre codificado del adjunto y descarta lo que no entiende", () => {
    expect(attachmentName("attachment; filename*=UTF-8''pago%20TX.zip")).toBe("pago TX.zip");
    expect(attachmentName("attachment; filename*=utf-8''a.zip; size=3")).toBe("a.zip");
    expect(attachmentName("attachment; filename=\"a.zip\"")).toBeNull();
    expect(attachmentName("attachment; filename*=UTF-8''%E0%A4%A")).toBeNull();
    expect(attachmentName(null)).toBeNull();
  });
});
