import { recordingAudit } from "./support/security-audit";
import { tokenClientAccess } from "./support/client-access";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { SecureFilesController } from "../src/modules/auth/secure-files.controller";
import type { AuthPrincipal } from "../src/modules/auth/auth.types";
import { TransactionsGateway } from "../src/modules/recharges/presentation/transactions.gateway";
import { VerificationStatus } from "../src/modules/recharges/domain/recharge.types";
import { TransactionPaymentStatus, TransactionRechargeStatus } from "../src/modules/recharges/domain/model/domain-status";

const admin: AuthPrincipal = { userId: "admin-1", username: "admin", role: "ADMIN", clientId: null, accountId: null, accountType: null };
const gestor = (userId: string): AuthPrincipal => ({ userId, username: userId, role: "GESTOR", clientId: null, accountId: null, accountType: null });
const client = (clientId: string): AuthPrincipal => ({ userId: `user-${clientId}`, username: clientId, role: "CLIENT", clientId, accountId: "account-1", accountType: "PREPAGO" });

describe("SecureFilesController fase 11", () => {
  function setup(mimeType = "image/png") {
    const database = { paymentReceipt: { findUnique: vi.fn().mockResolvedValue({
      originalName: "transferencia cliente.png", mimeType, url: "/uploads/receipts/receipt-1.png",
      id: "receipt-1", clientId: "client-1",
    }),
    /* La cartera del gestor la decide la base con receiptOwnershipWhere: aquí,
       el comprobante es solo de gestor-1. */
    findFirst: vi.fn(({ where }: { where: { client?: { is?: { AND?: { managerId?: string }[] } } } }) => Promise.resolve(where.client?.is?.AND?.[0]?.managerId === "gestor-1" ? { id: "receipt-1" } : null)) } };
    const response = { type: vi.fn(), set: vi.fn(), sendFile: vi.fn().mockReturnValue("sent") };
    const storage = { put: vi.fn(), get: vi.fn() };
    return { controller: new SecureFilesController(database as never, storage, recordingAudit(), tokenClientAccess()), database, response };
  }

  it("sirve evidencia por receiptId con headers privados e inline", async () => {
    const { controller, response } = setup();
    await expect(controller.receiptContent("receipt-1", admin, response as never)).resolves.toBe("sent");
    expect(response.type).toHaveBeenCalledWith("image/png");
    expect(response.set).toHaveBeenCalledWith(expect.objectContaining({
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store, max-age=0",
    }));
    expect(response.sendFile).toHaveBeenCalledWith("receipt-1.png", expect.objectContaining({ root: expect.stringContaining("uploads") }));
  });

  it("permite al propietario y bloquea a otro cliente", async () => {
    const own = setup();
    await expect(own.controller.receiptContent("receipt-1", client("client-1"), own.response as never)).resolves.toBe("sent");
    const other = setup();
    await expect(other.controller.receiptContent("receipt-1", client("client-2"), other.response as never)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("el gestor abre los comprobantes de su cartera y no los ajenos", async () => {
    const own = setup();
    await expect(own.controller.receiptContent("receipt-1", gestor("gestor-1"), own.response as never)).resolves.toBe("sent");
    // Fuera de su cartera, 404 y no 403: no confirma que el comprobante exista.
    const foreign = setup();
    await expect(foreign.controller.receiptContent("receipt-1", gestor("gestor-2"), foreign.response as never)).rejects.toBeInstanceOf(NotFoundException);
    expect(foreign.response.sendFile).not.toHaveBeenCalled();
  });

  it("rechaza formatos no permitidos aunque existan en base", async () => {
    const { controller, response } = setup("text/html");
    await expect(controller.receiptContent("receipt-1", admin, response as never)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("eventos de verificaciones fase 11", () => {
  it("publica la decision para administradores y para la cuenta propietaria", () => {
    const emit = vi.fn();
    const transport = { to: vi.fn(), emit };
    transport.to.mockReturnValue(transport);
    const gateway = new TransactionsGateway({} as never, { managerOfAccount: async () => null } as never, { isCurrent: async () => true } as never, tokenClientAccess());
    (gateway as unknown as { server: typeof transport }).server = transport;

    gateway.publishVerification({
      eventId: "event-1", verificationId: "verification-1", transactionId: "transaction-1", accountId: "account-1",
      status: VerificationStatus.APPROVED, paymentStatus: TransactionPaymentStatus.PAID,
      rechargeStatus: TransactionRechargeStatus.APPROVED, reason: null, version: 1, occurredAt: "2026-09-11T12:00:00.000Z",
    });

    expect(transport.to).toHaveBeenNthCalledWith(1, "transactions:admin");
    expect(transport.to).toHaveBeenNthCalledWith(2, "account:account-1");
    expect(emit).toHaveBeenCalledWith("verification:changed", expect.objectContaining({ verificationId: "verification-1" }));
  });
});
