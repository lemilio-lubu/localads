import "reflect-metadata";
import type { Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { tokenClientAccess } from "../../../../test/support/client-access";
import { ApplicationError } from "../../../common/errors/application.error";
import { ROLES_KEY } from "../../auth/auth.decorators";
import type { AuthPrincipal } from "../../auth/auth.types";
import type { DownloadPaymentDocuments } from "../application/use-cases/download-payment-documents";
import { AdminPaymentDocumentsController, ClientPaymentDocumentsController } from "./payment-documents.controller";

const client: AuthPrincipal = { userId: "u1", username: "cliente", role: "CLIENT", clientId: "c1", accountId: "a1", accountType: "PREPAGO" };
const admin: AuthPrincipal = { ...client, userId: "a1", role: "ADMIN", clientId: null, accountId: null, accountType: null };
const manager: AuthPrincipal = { ...admin, userId: "g1", role: "GESTOR" };

function setup(execute = vi.fn().mockResolvedValue({ content: new Uint8Array([80, 75, 5, 6]), mimeType: "application/zip", filename: "pago-TX-ñ.zip" })) {
  const response = { type: vi.fn(), set: vi.fn(), send: vi.fn() };
  const download = { execute } as unknown as DownloadPaymentDocuments;
  return { execute, response, mine: new ClientPaymentDocumentsController(download, tokenClientAccess()), team: new AdminPaymentDocumentsController(download) };
}

describe("descarga de los documentos del pago: controladores", () => {
  it("el cliente por su ruta, el equipo por la suya", () => {
    expect(Reflect.getMetadata(ROLES_KEY, ClientPaymentDocumentsController)).toEqual(["CLIENT"]);
    expect(Reflect.getMetadata(ROLES_KEY, AdminPaymentDocumentsController)).toEqual(["ADMIN", "GESTOR"]);
  });

  it("el cliente consulta con sus sucursales, el gestor con su cartera y el admin sin recorte", async () => {
    const { execute, response, mine, team } = setup();
    await mine.documents("r1", undefined, client, response as unknown as Response);
    expect(execute).toHaveBeenLastCalledWith({ receiptId: "r1", viewer: { userId: "u1", role: "CLIENT", clientIds: ["c1"] } });
    await mine.documents("r1", " c1 ", client, response as unknown as Response);
    expect(execute).toHaveBeenLastCalledWith({ receiptId: "r1", viewer: { userId: "u1", role: "CLIENT", clientIds: ["c1"] } });
    await expect(mine.documents("r1", "ajena", client, response as unknown as Response)).rejects.toMatchObject({ code: "BRANCH_NOT_FOUND" });
    await team.documents("r1", manager, response as unknown as Response);
    expect(execute).toHaveBeenLastCalledWith({ receiptId: "r1", viewer: { userId: "g1", role: "GESTOR", clientIds: [] } });
    await team.documents("r1", admin, response as unknown as Response);
    expect(execute).toHaveBeenLastCalledWith({ receiptId: "r1", viewer: { userId: "a1", role: "ADMIN", clientIds: [] } });
  });

  it("entrega el .zip como descarga, sin caché ni adivinar el tipo y con el nombre codificado", async () => {
    const { response, mine } = setup();
    await mine.documents("r1", undefined, client, response as unknown as Response);
    expect(response.type).toHaveBeenCalledWith("application/zip");
    expect(response.set).toHaveBeenCalledWith({
      "Content-Disposition": "attachment; filename*=UTF-8''pago-TX-%C3%B1.zip",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store, max-age=0",
    });
    expect([...response.send.mock.calls[0]![0]]).toEqual([80, 75, 5, 6]);
  });

  it("si el caso de uso lo niega, no se envía nada", async () => {
    const { response, team } = setup(vi.fn().mockRejectedValue(new ApplicationError("PAYMENT_NOT_FOUND", "El pago no existe", 404)));
    await expect(team.documents("r-x", manager, response as unknown as Response)).rejects.toMatchObject({ code: "PAYMENT_NOT_FOUND", status: 404 });
    expect(response.send).not.toHaveBeenCalled();
  });
});
