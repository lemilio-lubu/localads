import { describe, expect, it } from "vitest";
import {
  approveActivationRequest, approveVerification, completeTransaction, completeTransactionDetail, coveredBranches, coveredLabel, getAdminActivationRequests, getAdminTransactionDetail, getAdminTransactionsPage,
  getAdminVerifications, rejectActivationRequest, rejectVerification, resumeTransactionDetail, retryReceiptOcr, reviewActivationRequest, startTransactionRecharge, type VerificationPayment,
} from "./admin-recharges-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

const payment = (clientId: string): VerificationPayment => ({ paymentId: `p-${clientId}`, transactionId: "t", transactionCode: "REC-1", clientId, clientName: clientId, expectedAmount: 10, pautaAmount: 8, dueDate: null });
const bodyOf = (body: unknown) => JSON.parse(String(body));

describe("qué cubre una transferencia", () => {
  it("cuenta las sucursales distintas", () => {
    expect(coveredBranches([payment("norte"), payment("norte"), payment("sur")])).toBe(2);
  });

  it("nombra cuántas recargas paga y, si son de varias sucursales, de cuántas", () => {
    expect(coveredLabel([payment("norte")])).toBe("1 recarga");
    expect(coveredLabel([payment("norte"), payment("norte")])).toBe("2 recargas");
    expect(coveredLabel([payment("norte"), payment("sur"), payment("sur")])).toBe("3 recargas de 2 sucursales");
  });
});

describe("transacciones y verificaciones del equipo", () => {
  it("el listado envía solo los filtros con valor", async () => {
    const api = spyApi(jsonResponse({ items: [] }), jsonResponse({ items: [] }));
    await getAdminTransactionsPage({ page: 2, limit: 20, search: "", owner: "unassigned", from: "2026-12-10T05:00:00.000Z", clientId: undefined });
    await getAdminTransactionsPage();
    expect(api.requests().map((request) => request.url)).toEqual([
      "/api/v1/admin/transactions?page=2&limit=20&owner=unassigned&from=2026-12-10T05%3A00%3A00.000Z",
      "/api/v1/admin/transactions",
    ]);
    expect(api.last().cache).toBe("no-store");
  });

  it("detalle, ejecución y reanudación con su método, ruta y cuerpo", async () => {
    const api = spyApi(...Array.from({ length: 5 }, () => jsonResponse({})));
    await getAdminTransactionDetail("t/1");
    await startTransactionRecharge("t1");
    await completeTransactionDetail("t1", "d1", "49.90");
    await completeTransaction("t1");
    await resumeTransactionDetail("t1", "d1", 4);
    const requests = api.requests();
    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      "GET /api/v1/admin/transactions/t%2F1",
      "POST /api/v1/transactions/t1/start",
      "PATCH /api/v1/transactions/t1/details/d1/complete",
      "POST /api/v1/transactions/t1/complete",
      "PATCH /api/v1/transactions/t1/details/d1/resume",
    ]);
    expect(bodyOf(requests[2]!.body)).toEqual({ effectiveAmount: "49.90" });
    expect(bodyOf(requests[4]!.body)).toEqual({ expectedVersion: 4 });
  });

  it("verificaciones: lista filtrada, aprobar con o sin nota, rechazar con motivo y repetir el OCR", async () => {
    const api = spyApi(...Array.from({ length: 6 }, () => jsonResponse({})));
    await getAdminVerifications({ scope: "REVIEW", page: 1 });
    await getAdminVerifications();
    await approveVerification("v1", "  todo bien  ");
    await approveVerification("v1", "   ");
    await rejectVerification("v1", "  monto distinto ");
    await retryReceiptOcr("r1");
    const requests = api.requests();
    expect(requests[0]!.url).toBe("/api/v1/admin/verifications?scope=REVIEW&page=1");
    expect(requests[1]!.url).toBe("/api/v1/admin/verifications");
    expect(requests[2]).toMatchObject({ url: "/api/v1/transaction-verifications/v1/approve", method: "PATCH" });
    expect(bodyOf(requests[2]!.body)).toEqual({ notes: "todo bien" });
    expect(bodyOf(requests[3]!.body)).toEqual({});
    expect(requests[4]).toMatchObject({ url: "/api/v1/transaction-verifications/v1/reject", method: "PATCH" });
    expect(bodyOf(requests[4]!.body)).toEqual({ reason: "monto distinto" });
    expect(requests[5]).toMatchObject({ url: "/api/v1/transaction-receipts/r1/ocr", method: "POST" });
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "Ya fue decidida" }, 409), new Response("", { status: 500 }));
    await expect(approveVerification("v1")).rejects.toThrow("Ya fue decidida");
    await expect(getAdminTransactionDetail("t1")).rejects.toThrow("No fue posible completar la operación");
  });
});

describe("solicitudes de activación", () => {
  it("con un estado, pide ese estado (y la bandeja si se indica)", async () => {
    const api = spyApi(jsonResponse([{ id: "a1" }]));
    expect(await getAdminActivationRequests("APPROVED", "unassigned")).toEqual([{ id: "a1" }]);
    expect(api.last().url).toBe("/api/v1/admin/campaign-activation-requests?status=APPROVED&owner=unassigned");
  });

  it("sin estado, junta pendientes y en revisión, de la más nueva a la más antigua", async () => {
    const api = spyApi(
      jsonResponse([{ id: "p1", createdAt: "2026-12-01T00:00:00Z" }, { id: "p2", createdAt: "2026-12-09T00:00:00Z" }]),
      jsonResponse([{ id: "r1", createdAt: "2026-12-05T00:00:00Z" }]),
    );
    const result = await getAdminActivationRequests();
    expect(result.map((item) => item.id)).toEqual(["p2", "r1", "p1"]);
    expect(api.requests().map((request) => request.url)).toEqual([
      "/api/v1/admin/campaign-activation-requests?status=PENDING",
      "/api/v1/admin/campaign-activation-requests?status=IN_REVIEW",
    ]);
  });

  it("revisar, aprobar y rechazar con su cuerpo", async () => {
    const api = spyApi(jsonResponse({}), jsonResponse({}), jsonResponse({}));
    await reviewActivationRequest("a1");
    await approveActivationRequest("a1");
    await rejectActivationRequest("a1", "  cuenta ajena ");
    const [review, approve, reject] = api.requests();
    expect(review).toMatchObject({ url: "/api/v1/admin/campaign-activation-requests/a1/review", method: "PATCH", body: "{}" });
    expect(approve).toMatchObject({ url: "/api/v1/admin/campaign-activation-requests/a1/approve", method: "PATCH", body: "{}" });
    expect(reject).toMatchObject({ url: "/api/v1/admin/campaign-activation-requests/a1/reject", method: "PATCH" });
    expect(bodyOf(reject!.body)).toEqual({ reason: "cuenta ajena" });
  });
});
