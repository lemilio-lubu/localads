import { ClientAccessPolicy } from "../../auth/client-access.policy";
import { Body, Controller, ForbiddenException, HttpCode, HttpStatus, Param, Patch, Post, UploadedFile, UseFilters, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { receiptUploadOptions } from "./receipt-upload.options";
import { ApplicationError } from "../../../common/errors/application.error";
import { TransactionReceiptOcrDispatcher } from "../application/services/transaction-receipt-ocr-dispatcher";
import { ApproveTransactionVerification } from "../application/use-cases/approve-transaction-verification";
import { ProcessTransactionReceiptOcr } from "../application/use-cases/process-transaction-receipt-ocr";
import { RejectTransactionVerification } from "../application/use-cases/reject-transaction-verification";
import { UploadPaymentReceipt } from "../application/use-cases/upload-payment-receipt";
import { ApplicationErrorFilter } from "./application-error.filter";
import { scopeFor } from "../../../common/access/manager-scope";
import { AssertManagerScope } from "../application/ports/manager-scope.ports";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import {
  ApproveTransactionVerificationDto,
  RejectTransactionVerificationDto,
} from "./dto/transaction-verification-decision.dto";

@Controller()
@UseFilters(ApplicationErrorFilter)
export class TransactionVerificationsController {
  constructor(
    private readonly processReceiptOcr: ProcessTransactionReceiptOcr,
    private readonly approveVerification: ApproveTransactionVerification,
    private readonly rejectVerification: RejectTransactionVerification,
    private readonly uploadReceipt: UploadPaymentReceipt,
    private readonly ocrDispatcher: TransactionReceiptOcrDispatcher,
    private readonly scope: AssertManagerScope,
    private readonly access?: ClientAccessPolicy,
  ) {}

  @Post("transaction-receipts/:receiptId/ocr")
  @Roles("ADMIN", "GESTOR")
  @HttpCode(HttpStatus.OK)
  async processOrRetryOcr(@Param("receiptId") receiptId: string, @CurrentUser() user: AuthPrincipal) {
    await this.scope.receipt(receiptId, scopeFor(user));
    return this.processReceiptOcr.execute({ receiptId });
  }

  /* La pertenencia se comprueba antes de invocar el caso de uso: una
     verificacion fuera de la cartera no llega a evaluarse siquiera.

     Aprobar declara el pago recibido: deja el pago en PAID y, en PREPAGO, la
     recarga en APPROVED, que es lo que libera la ejecucion. Estuvo reservado a
     ADMIN (4d38f6e) y se reabrio al gestor por decision de negocio: aprueba
     solo dentro de su cartera, y la decision queda firmada con su id en
     decidedBy, visible en la pantalla de verificaciones. */
  @Patch("transaction-verifications/:verificationId/approve")
  @Roles("ADMIN", "GESTOR")
  @HttpCode(HttpStatus.OK)
  async approve(
    @Param("verificationId") verificationId: string,
    @Body() body: ApproveTransactionVerificationDto,
    @CurrentUser() user?: AuthPrincipal,
  ) {
    if (user) await this.scope.verification(verificationId, scopeFor(user));
    return this.approveVerification.execute({ verificationId, notes: body.notes, administratorId: user?.userId ?? body.administratorId });
  }

  @Patch("transaction-verifications/:verificationId/reject")
  @Roles("ADMIN", "GESTOR")
  @HttpCode(HttpStatus.OK)
  async reject(
    @Param("verificationId") verificationId: string,
    @Body() body: RejectTransactionVerificationDto,
    @CurrentUser() user?: AuthPrincipal,
  ) {
    if (user) await this.scope.verification(verificationId, scopeFor(user));
    return this.rejectVerification.execute({ verificationId, reason: body.reason, administratorId: user?.userId ?? body.administratorId });
  }

  @Post("payments/:paymentId/receipts")
  @Roles("CLIENT")
  @UseInterceptors(FileInterceptor("receipt", receiptUploadOptions))
  async addPaymentReceipt(
    @Param("paymentId") paymentId: string,
    @UploadedFile() file?: Express.Multer.File,
    @CurrentUser() user?: AuthPrincipal,
  ) {
    return this.storeReceipt([paymentId], file, user);
  }

  /* Una transferencia que paga varias recargas pospago del mismo cliente. El
     formulario repite el campo paymentIds una vez por pago. */
  @Post("payment-receipts")
  @Roles("CLIENT")
  @UseInterceptors(FileInterceptor("receipt", receiptUploadOptions))
  async addGroupedPaymentReceipt(
    @Body("paymentIds") paymentIds: unknown,
    @UploadedFile() file?: Express.Multer.File,
    @CurrentUser() user?: AuthPrincipal,
  ) {
    const ids = (Array.isArray(paymentIds) ? paymentIds : [paymentIds])
      .filter((id): id is string => typeof id === "string" && id.trim().length > 0);
    if (ids.length === 0) throw new ApplicationError("PAYMENT_REQUIRED", "Elige al menos un pago");
    return this.storeReceipt(ids, file, user);
  }

  /* La pertenencia la decide el caso de uso con las sucursales de la
     persona: un pago ajeno se rechaza antes de guardar el archivo. */
  private async storeReceipt(paymentIds: readonly string[], file: Express.Multer.File | undefined, user: AuthPrincipal | undefined) {
    if (!file) throw new ApplicationError("RECEIPT_REQUIRED", "Debes adjuntar un comprobante valido");
    const clientIds = user ? await this.ownBranches(user) : undefined;
    const receipt = await this.uploadReceipt.execute({
      paymentIds,
      clientIds,
      file: {
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        buffer: file.buffer,
      },
    }).catch((error: unknown) => {
      /* Mismo 403 para un pago inexistente y uno ajeno: no revela cuáles existen. */
      if (error instanceof ApplicationError && ["PAYMENT_NOT_FOUND", "PAYMENT_NOT_OWNED"].includes(error.code)) {
        throw new ForbiddenException("No puedes cargar comprobantes para este pago");
      }
      throw error;
    });
    this.ocrDispatcher.dispatch(receipt.id);
    return receipt;
  }

  private async ownBranches(user: AuthPrincipal) {
    if (!this.access) throw new Error("ClientAccessPolicy no está disponible");
    try { return await this.access.clientIds(user); }
    catch { throw new ForbiddenException("No puedes cargar comprobantes para este pago"); }
  }
}
