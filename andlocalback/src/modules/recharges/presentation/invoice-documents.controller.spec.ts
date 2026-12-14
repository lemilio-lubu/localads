import "reflect-metadata";
import type { Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { tokenClientAccess } from "../../../../test/support/client-access";
import { ApplicationError } from "../../../common/errors/application.error";
import { ROLES_KEY } from "../../auth/auth.decorators";
import type { AuthPrincipal } from "../../auth/auth.types";
import type { GetInvoiceDocument } from "../application/use-cases/get-invoice-document";
import { InvoiceDocumentsController } from "./invoice-documents.controller";

/* El controlador del PDF de factura: quién mira lo dice el token, y el PDF
   sale sin caché y sin que el navegador adivine el tipo. La regla de quién
   puede abrirla está probada en el caso de uso (test/invoice-authorization.spec.ts). */
const client: AuthPrincipal = { userId: "u1", username: "cliente", role: "CLIENT", clientId: "c1", accountId: "a1", accountType: "PREPAGO" };
const admin: AuthPrincipal = { ...client, role: "ADMIN", clientId: null, accountId: null, accountType: null };

function setup(execute = vi.fn().mockResolvedValue({ content: new Uint8Array([37, 80, 68, 70]), mimeType: "application/pdf", filename: "factura 001-001 ñ.pdf" })) {
  const response = { type: vi.fn(), set: vi.fn(), send: vi.fn() };
  const subject = new InvoiceDocumentsController({ execute } as unknown as GetInvoiceDocument, tokenClientAccess());
  return { execute, response, subject };
}

describe("PDF de factura: controlador", () => {
  it("lo abren el equipo y los clientes, nadie más", () => {
    expect(Reflect.getMetadata(ROLES_KEY, InvoiceDocumentsController)).toEqual(["ADMIN", "GESTOR", "CLIENT"]);
  });

  it("el cliente consulta con sus sucursales; el equipo sin ellas", async () => {
    const { execute, response, subject } = setup();
    await subject.content("inv-1", client, response as unknown as Response);
    expect(execute).toHaveBeenCalledWith({ invoiceId: "inv-1", viewer: { userId: "u1", role: "CLIENT", clientIds: ["c1"] } });
    await subject.content("inv-1", admin, response as unknown as Response);
    expect(execute).toHaveBeenLastCalledWith({ invoiceId: "inv-1", viewer: { userId: "u1", role: "ADMIN", clientIds: [] } });
  });

  it("sirve el PDF en línea, sin caché, sin adivinar el tipo y con el nombre codificado", async () => {
    const { response, subject } = setup();
    await subject.content("inv-1", client, response as unknown as Response);
    expect(response.type).toHaveBeenCalledWith("application/pdf");
    expect(response.set).toHaveBeenCalledWith({
      "Content-Disposition": "inline; filename*=UTF-8''factura%20001-001%20%C3%B1.pdf",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store, max-age=0",
    });
    expect(Buffer.from(response.send.mock.calls[0]![0]).toString()).toBe("%PDF");
  });

  it("si el caso de uso la niega, no se envía nada", async () => {
    const { response, subject } = setup(vi.fn().mockRejectedValue(new ApplicationError("INVOICE_NOT_FOUND", "No existe", 404)));
    await expect(subject.content("inv-x", client, response as unknown as Response)).rejects.toMatchObject({ code: "INVOICE_NOT_FOUND", status: 404 });
    expect(response.send).not.toHaveBeenCalled();
  });
});
