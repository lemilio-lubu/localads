import { describe, expect, it } from "vitest";
import {
  createActivationRequest, createPostpaidTransaction, createPrepaidTransaction, getActivationRequests, getMyBranches, getMyPayablePayments, getMyPautas, getMyPayments, getMyTransactionDetail, getMyWallet,
  getRechargeContext, landingFor, latestReceiptOf, resolveApiAssetUrl, transactionsRealtimeUrl, uploadGroupedPaymentReceipt, uploadPaymentReceipt, type ClientTransactionDetail,
} from "./recharges-api";
import { jsonResponse, spyApi, user } from "../../test/fixtures-lib";

const lines = [{ pautaId: "p1", platform: "META" as const, amount: 50 }, { pautaId: "p2", platform: "TIKTOK" as const, amount: 10.5 }];

describe("consultas del cliente", () => {
  it("sin sucursal, el servidor responde con todas o la de siempre", async () => {
    const api = spyApi(...Array.from({ length: 6 }, () => jsonResponse([])));
    await getMyBranches();
    await getMyPautas();
    await getRechargeContext();
    await getMyPayablePayments();
    await getMyWallet();
    await getMyTransactionDetail("t/1");
    expect(api.requests().map((request) => request.url)).toEqual([
      "/api/v1/me/branches", "/api/v1/me/pautas", "/api/v1/me/recharge-context", "/api/v1/me/payable-payments", "/api/v1/me/wallet", "/api/v1/me/transactions/t%2F1",
    ]);
    expect(api.last().cache).toBe("no-store");
  });

  it("con sucursal, cada consulta la lleva en ?clientId", async () => {
    const api = spyApi(...Array.from({ length: 4 }, () => jsonResponse([])));
    await getMyPautas("sur id");
    await getRechargeContext("sur id");
    await getMyPayablePayments("sur id");
    await getMyWallet("sur id");
    expect(api.requests().every((request) => request.url.endsWith("?clientId=sur%20id"))).toBe(true);
  });

  it("los pagos van paginados de 20 en 20 por defecto", async () => {
    const api = spyApi(jsonResponse({ items: [] }));
    await getMyPayments();
    expect(api.last().url).toBe("/api/v1/me/payments?page=1&limit=20");
  });

  it("los pagos envían búsqueda, plataforma, fechas y sucursal", async () => {
    const api = spyApi(jsonResponse({ items: [] }));
    await getMyPayments({ page: 3, limit: 10, search: "TX-1", platform: "META", from: "2026-12-01", to: "2026-12-10", clientId: "sur" });
    const query = new URL(api.last().url, "http://x").searchParams;
    expect(Object.fromEntries(query)).toEqual({ page: "3", limit: "10", search: "TX-1", platform: "META", from: "2026-12-01T05:00:00.000Z", to: "2026-12-11T04:59:59.999Z", clientId: "sur" });
  });

  it("el filtro de fechas del cliente cubre el día entero de Ecuador", async () => {
    const api = spyApi(jsonResponse({ items: [] }));
    await getMyPayments({ from: "2026-12-10", to: "2026-12-10" });
    const query = new URL(api.last().url, "http://x").searchParams;
    expect(query.get("from")).toBe("2026-12-10T05:00:00.000Z");
    expect(query.get("to")).toBe("2026-12-11T04:59:59.999Z");
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "Sucursal ajena" }, 403), new Response("", { status: 500 }));
    await expect(getMyWallet("otra")).rejects.toThrow("Sucursal ajena");
    await expect(getMyBranches()).rejects.toThrow("No fue posible completar la operación");
  });
});

describe("a dónde entra el cliente", () => {
  it("el equipo y quien debe cambiar la clave van a su inicio sin consultar pautas", async () => {
    const api = spyApi();
    expect(await landingFor(user({ role: "ADMIN" }))).toBe("/admin/clientes");
    expect(await landingFor(user({ mustChangePassword: true }))).toBe("/cambiar-contrasena");
    expect(api.requests()).toHaveLength(0);
  });

  it("quien ya recargó entra a «tus activos»; quien no, a recargar", async () => {
    spyApi(jsonResponse([{ lastRechargeAt: null }, { lastRechargeAt: "2026-12-01T00:00:00Z" }]), jsonResponse([{ lastRechargeAt: null }]));
    expect(await landingFor(user({ accountType: "POSTPAGO" }))).toBe("/flex/activos");
    expect(await landingFor(user({ accountType: "PREPAGO" }))).toBe("/prepago");
  });

  it("si las pautas no se pueden leer, entra a recargar", async () => {
    spyApi(new Response("", { status: 500 }));
    expect(await landingFor(user())).toBe("/prepago");
  });
});

describe("recargas y comprobantes", () => {
  it("la recarga prepago va como formulario con los importes a dos decimales y su clave", async () => {
    const api = spyApi(jsonResponse({ id: "t1" }));
    const receipt = new File(["x"], "comprobante.pdf");
    await createPrepaidTransaction("a1", lines, receipt, "web-1");
    const request = api.last();
    expect(request).toMatchObject({ url: "/api/v1/transactions/prepaid", method: "POST" });
    expect(request.headers.get("Idempotency-Key")).toBe("web-1");
    const form = request.body as FormData;
    expect(form.get("accountId")).toBe("a1");
    expect(JSON.parse(String(form.get("details")))).toEqual([{ pautaId: "p1", platform: "META", amount: "50.00" }, { pautaId: "p2", platform: "TIKTOK", amount: "10.50" }]);
    expect((form.get("receipt") as File).name).toBe("comprobante.pdf");
    expect(form.has("billingProfileId")).toBe(false);
  });

  it("las dos recargas llevan a quién se factura cuando el cliente lo eligió", async () => {
    const api = spyApi(jsonResponse({ id: "t1" }), jsonResponse({ id: "t2" }));
    await createPrepaidTransaction("a1", lines, new File(["x"], "comprobante.pdf"), "web-3", "own");
    await createPostpaidTransaction("a1", lines, "web-4", "perfil-1");
    const [prepaid, postpaid] = api.requests();
    expect((prepaid!.body as FormData).get("billingProfileId")).toBe("own");
    expect(JSON.parse(String(postpaid!.body))).toMatchObject({ accountId: "a1", billingProfileId: "perfil-1" });
  });

  it("la recarga pospago va en JSON con su clave", async () => {
    const api = spyApi(jsonResponse({ id: "t1" }));
    await createPostpaidTransaction("a1", lines, "web-2");
    const request = api.last();
    expect(request).toMatchObject({ url: "/api/v1/transactions/postpaid", method: "POST" });
    expect(request.headers.get("Idempotency-Key")).toBe("web-2");
    expect(request.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(request.body))).toEqual({ accountId: "a1", details: [{ pautaId: "p1", platform: "META", amount: "50.00" }, { pautaId: "p2", platform: "TIKTOK", amount: "10.50" }] });
  });

  it("sube el comprobante de un pago o de varios a la vez", async () => {
    const api = spyApi(jsonResponse({ id: "r1" }), jsonResponse({ id: "r2" }));
    const receipt = new File(["x"], "transferencia.png");
    await uploadPaymentReceipt("p/1", receipt);
    await uploadGroupedPaymentReceipt(["p1", "p2"], receipt);
    const [single, grouped] = api.requests();
    expect(single).toMatchObject({ url: "/api/v1/payments/p%2F1/receipts", method: "POST" });
    expect((single!.body as FormData).get("receipt")).toBeInstanceOf(File);
    expect(grouped).toMatchObject({ url: "/api/v1/payment-receipts", method: "POST" });
    expect((grouped!.body as FormData).getAll("paymentIds")).toEqual(["p1", "p2"]);
  });

  it("solicita la activación con el primer importe a dos decimales y lista las de la cuenta", async () => {
    const api = spyApi(jsonResponse({ id: "s1" }), jsonResponse([]));
    await createActivationRequest({ accountId: "a1", platform: "GOOGLE", requesterName: "Ana", externalAccountId: "123", phone: "099", firstRechargeAmount: 100 });
    await getActivationRequests("a 1");
    const [create, list] = api.requests();
    expect(create).toMatchObject({ url: "/api/v1/campaign-activation-requests", method: "POST" });
    expect(JSON.parse(String(create!.body))).toMatchObject({ firstRechargeAmount: "100.00", platform: "GOOGLE" });
    expect(list!.url).toBe("/api/v1/campaign-activation-requests?accountId=a%201");
  });
});

describe("comprobante más reciente", () => {
  const withReceipts = (receipts: Array<{ id: string; createdAt: string }>) => ({ payment: { receipts } }) as unknown as Pick<ClientTransactionDetail, "payment">;

  it("elige por fecha, no por posición", () => {
    expect(latestReceiptOf(withReceipts([{ id: "a", createdAt: "2026-12-01" }, { id: "c", createdAt: "2026-12-09" }, { id: "b", createdAt: "2026-12-05" }]))?.id).toBe("c");
  });

  it("sin pago o sin comprobantes es null", () => {
    expect(latestReceiptOf(withReceipts([]))).toBeNull();
    expect(latestReceiptOf({ payment: null } as unknown as Pick<ClientTransactionDetail, "payment">)).toBeNull();
  });
});

describe("direcciones de la API", () => {
  it("el tiempo real va al origen de la API, en /transactions", () => {
    expect(transactionsRealtimeUrl).toBe("http://localhost:3001/transactions");
  });

  it("las rutas /files/ llevan el prefijo de la API", () => {
    expect(resolveApiAssetUrl("/files/invoices/i1/content")).toBe("/api/v1/files/invoices/i1/content");
  });

  it("una dirección del propio backend queda relativa; una ajena, completa", () => {
    expect(resolveApiAssetUrl("http://localhost:3001/uploads/a.pdf?v=1#p2")).toBe("/uploads/a.pdf?v=1#p2");
    expect(resolveApiAssetUrl("/uploads/a.pdf")).toBe("/uploads/a.pdf");
    expect(resolveApiAssetUrl("https://cdn.ejemplo.com/a.pdf")).toBe("https://cdn.ejemplo.com/a.pdf");
  });
});
