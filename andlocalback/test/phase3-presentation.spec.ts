import "reflect-metadata";
import { tokenClientAccess } from "./support/client-access";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { describe, expect, it, vi } from "vitest";
import { AssertManagerScope } from "../src/modules/recharges/application/ports/manager-scope.ports";
import { TransactionReceiptOcrDispatcher } from "../src/modules/recharges/application/services/transaction-receipt-ocr-dispatcher";
import { ApproveTransactionVerification } from "../src/modules/recharges/application/use-cases/approve-transaction-verification";
import { ProcessTransactionReceiptOcr } from "../src/modules/recharges/application/use-cases/process-transaction-receipt-ocr";
import { RejectTransactionVerification } from "../src/modules/recharges/application/use-cases/reject-transaction-verification";
import { UploadPaymentReceipt } from "../src/modules/recharges/application/use-cases/upload-payment-receipt";
import { ApplicationError } from "../src/common/errors/application.error";
import {
  ApproveTransactionVerificationDto,
  RejectTransactionVerificationDto,
} from "../src/modules/recharges/presentation/dto/transaction-verification-decision.dto";
import { TransactionVerificationsController } from "../src/modules/recharges/presentation/transaction-verifications.controller";
import { ROLES_KEY } from "../src/modules/auth/auth.decorators";

/* Doble que nunca recorta: equivale al alcance de un admin. */
const sinRecorte = new AssertManagerScope({ ownsTransaction: async () => true, ownsVerification: async () => true, ownsActivationRequest: async () => true, ownsReceipt: async () => true, managerOfClient: async () => null, managerOfAccount: async () => null });
const administrador = { userId: "admin-1", username: "admin", role: "ADMIN" as const, clientId: null, accountId: null, accountType: null };

describe("Fase 3 - DTO de decisiones administrativas", () => {

  it("acepta notas opcionales al aprobar", async () => {
    const dto = plainToInstance(ApproveTransactionVerificationDto, {
      administratorId: "admin-001",
      notes: "Validado contra el banco",
    });
    expect(await validate(dto)).toEqual([]);
  });

  it("exige motivo al rechazar", async () => {
    const dto = plainToInstance(RejectTransactionVerificationDto, { administratorId: "admin-001" });
    expect(await validate(dto)).not.toEqual([]);
  });
});

describe("Fase 3 - TransactionVerificationsController", () => {
  function setup() {
    const processOcr = { execute: vi.fn(async () => ({ id: "verification-001" })) };
    const approve = { execute: vi.fn(async () => ({ status: "APROBADA" })) };
    const reject = { execute: vi.fn(async () => ({ status: "RECHAZADA" })) };
    const upload = { execute: vi.fn(async () => ({ id: "receipt-002", status: "LOADED" })) };
    const dispatcher = { dispatch: vi.fn() };
    const controller = new TransactionVerificationsController(
      processOcr as unknown as ProcessTransactionReceiptOcr,
      approve as unknown as ApproveTransactionVerification,
      reject as unknown as RejectTransactionVerification,
      upload as unknown as UploadPaymentReceipt,
      dispatcher as unknown as TransactionReceiptOcrDispatcher,
      sinRecorte,
      // Las sucursales de la persona: aquí, solo la del token.
      { clientIds: vi.fn(async (user: { clientId: string }) => [user.clientId]) } as never,
    );
    return { controller, processOcr, approve, reject, upload, dispatcher };
  }

  it("expone procesamiento/reintento OCR por receiptId", async () => {
    const { controller, processOcr } = setup();
    await controller.processOrRetryOcr("receipt-001", administrador);
    expect(processOcr.execute).toHaveBeenCalledWith({ receiptId: "receipt-001" });
  });

  it("mapea aprobacion con administrador y notas", async () => {
    const { controller, approve } = setup();
    await controller.approve("verification-001", { administratorId: "admin-001", notes: "OK" });
    expect(approve.execute).toHaveBeenCalledWith({
      verificationId: "verification-001",
      administratorId: "admin-001",
      notes: "OK",
    });
  });

  it("mapea rechazo con motivo", async () => {
    const { controller, reject } = setup();
    await controller.reject("verification-001", { administratorId: "admin-001", reason: "Referencia repetida" });
    expect(reject.execute).toHaveBeenCalledWith({
      verificationId: "verification-001",
      administratorId: "admin-001",
      reason: "Referencia repetida",
    });
  });

  it("una verificación fuera de la cartera del gestor no llega al caso de uso", async () => {
    const { controller, approve } = setup();
    const gestor = { ...administrador, userId: "gestor-1", username: "gestor", role: "GESTOR" as const };
    const ajena = new TransactionVerificationsController(
      {} as never, approve as never, {} as never, {} as never, {} as never,
      new AssertManagerScope({ ownsTransaction: async () => false, ownsVerification: async () => false, ownsActivationRequest: async () => false, ownsReceipt: async () => false, managerOfClient: async () => null, managerOfAccount: async () => null }),
      tokenClientAccess(),
    );
    await expect(ajena.approve("verification-ajena", { administratorId: "gestor-1" }, gestor))
      .rejects.toMatchObject({ code: "VERIFICATION_NOT_FOUND", status: 404 });
    expect(approve.execute).not.toHaveBeenCalled();
    void controller;
  });

  it("carga evidencia y despacha su OCR fuera del caso de uso", async () => {
    const { controller, upload, dispatcher } = setup();
    const file = {
      originalname: "pago.pdf",
      mimetype: "application/pdf",
      size: 20,
      buffer: Buffer.from("%PDF evidence"),
    } as Express.Multer.File;
    await controller.addPaymentReceipt("payment-001", file);
    expect(upload.execute).toHaveBeenCalledWith({
      paymentIds: ["payment-001"],
      clientIds: undefined,
      file: {
        originalName: "pago.pdf",
        mimeType: "application/pdf",
        size: 20,
        buffer: file.buffer,
      },
    });
    expect(dispatcher.dispatch).toHaveBeenCalledWith("receipt-002");
  });

  const cliente = { userId: "user-1", username: "cliente", role: "CLIENT" as const, clientId: "client-1", accountId: "account-1", accountType: "POSTPAGO" };
  const evidencia = { originalname: "pago.png", mimetype: "image/png", size: 20, buffer: Buffer.from("png") } as Express.Multer.File;

  it("el pago agrupado lee los pagos repetidos del formulario y pasa el cliente del token", async () => {
    const { controller, upload, dispatcher } = setup();
    await controller.addGroupedPaymentReceipt(["payment-1", " ", "payment-2"], evidencia, cliente);
    expect(upload.execute).toHaveBeenCalledWith(expect.objectContaining({ paymentIds: ["payment-1", "payment-2"], clientIds: ["client-1"] }));
    expect(dispatcher.dispatch).toHaveBeenCalledWith("receipt-002");

    await controller.addGroupedPaymentReceipt("payment-3", evidencia, cliente);
    expect(upload.execute).toHaveBeenLastCalledWith(expect.objectContaining({ paymentIds: ["payment-3"] }));
    await expect(controller.addGroupedPaymentReceipt(undefined, evidencia, cliente)).rejects.toMatchObject({ code: "PAYMENT_REQUIRED" });
  });

  it.each(["PAYMENT_NOT_FOUND", "PAYMENT_NOT_OWNED"])("responde 403 sin revelar si el pago existe (%s)", async (code) => {
    const { controller, upload, dispatcher } = setup();
    upload.execute.mockRejectedValueOnce(new ApplicationError(code, "x", 404));
    await expect(controller.addPaymentReceipt("payment-ajeno", evidencia, cliente)).rejects.toMatchObject({ status: 403 });
    expect(dispatcher.dispatch).not.toHaveBeenCalled();
  });

  it("rechaza la carga sin archivo antes de tocar aplicacion", async () => {
    const { controller, upload } = setup();
    await expect(controller.addPaymentReceipt("payment-001", undefined))
      .rejects.toMatchObject({ code: "RECEIPT_REQUIRED" });
    expect(upload.execute).not.toHaveBeenCalled();
  });
});
