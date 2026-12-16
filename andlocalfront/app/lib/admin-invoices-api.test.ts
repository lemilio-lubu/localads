import { describe, expect, it } from "vitest";
import { getUnissuedInvoices, retryInvoice } from "./admin-invoices-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

describe("facturas sin autorizar", () => {
  it("lista las pendientes sin caché", async () => {
    const api = spyApi(jsonResponse([{ invoiceId: "i1" }]));
    expect(await getUnissuedInvoices()).toEqual([{ invoiceId: "i1" }]);
    expect(api.last()).toMatchObject({ url: "/api/v1/admin/invoices/unauthorized", method: "GET", cache: "no-store" });
  });

  it("reintenta una factura por su id codificado", async () => {
    const api = spyApi(jsonResponse({ status: "AUTHORIZED" }));
    expect(await retryInvoice("i 1")).toEqual({ status: "AUTHORIZED" });
    expect(api.last()).toMatchObject({ url: "/api/v1/admin/invoices/i%201/retry", method: "POST", cache: "no-store" });
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: ["Migo no responde"] }, 502), new Response("", { status: 500 }));
    await expect(retryInvoice("i1")).rejects.toThrow("Migo no responde");
    await expect(getUnissuedInvoices()).rejects.toThrow("No fue posible completar la operación");
  });
});
