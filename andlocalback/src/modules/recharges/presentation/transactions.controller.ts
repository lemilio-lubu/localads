import {
  Body,
  Controller,
  Headers,
  Post,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from "@nestjs/common";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { requireOwnAccount } from "../../auth/own-account";
import { ClientAccessPolicy } from "../../auth/client-access.policy";
import { FileInterceptor } from "@nestjs/platform-express";
import { receiptUploadOptions } from "./receipt-upload.options";
import { ApplicationError } from "../../../common/errors/application.error";
import { RequestPrepaidTransaction } from "../application/use-cases/request-prepaid-transaction";
import { RequestPostpaidTransaction } from "../application/use-cases/request-postpaid-transaction";
import { TransactionReceiptOcrDispatcher } from "../application/services/transaction-receipt-ocr-dispatcher";
import { ApplicationErrorFilter } from "./application-error.filter";
import { TransactionsGateway } from "./transactions.gateway";
import { RequestPrepaidTransactionDto } from "./dto/request-prepaid-transaction.dto";
import { RequestPostpaidTransactionDto } from "./dto/request-postpaid-transaction.dto";

const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{8,128}$/;

@Controller("transactions")
@UseFilters(ApplicationErrorFilter)
export class TransactionsController {
  constructor(
    private readonly requestPrepaidTransaction: RequestPrepaidTransaction,
    private readonly ocrDispatcher: TransactionReceiptOcrDispatcher,
    private readonly requestPostpaidTransaction: RequestPostpaidTransaction,
    private readonly access: ClientAccessPolicy,
    private readonly realtime?: TransactionsGateway,
  ) {}

  @Post("prepaid")
  @Roles("CLIENT")
  @UseInterceptors(FileInterceptor("receipt", receiptUploadOptions))
  async requestPrepaid(
    @Body() body: RequestPrepaidTransactionDto,
    @Headers("idempotency-key") rawIdempotencyKey: string | undefined,
    @UploadedFile() file?: Express.Multer.File,
    @CurrentUser() user?: AuthPrincipal,
  ) {
    const idempotencyKey = rawIdempotencyKey?.trim();
    if (!idempotencyKey) {
      throw new ApplicationError("IDEMPOTENCY_KEY_REQUIRED", "La clave de idempotencia es obligatoria");
    }
    if (!idempotencyKeyPattern.test(idempotencyKey)) {
      throw new ApplicationError(
        "INVALID_IDEMPOTENCY_KEY",
        "La clave de idempotencia debe tener entre 8 y 128 caracteres validos",
      );
    }
    if (!file) {
      throw new ApplicationError("RECEIPT_REQUIRED", "Debes adjuntar un comprobante valido");
    }

    const transaction = await this.requestPrepaidTransaction.execute({
      accountId: await requireOwnAccount(this.access, user, body.accountId),
      idempotencyKey,
      ...(body.billingProfileId ? { billingProfileId: body.billingProfileId } : {}),
      details: body.details.map((detail) => ({
        pautaId: detail.pautaId,
        platform: detail.platform,
        amount: Number(detail.amount),
      })),
      receipt: {
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        buffer: file.buffer,
      },
    });
    this.ocrDispatcher.dispatch(transaction.receipt.id);
    /* El gestor y el admin ven la recarga nueva sin esperar al sondeo. */
    this.realtime?.publishPlatforms(transaction.clientId);
    return transaction;
  }

  @Post("postpaid")
  @Roles("CLIENT")
  async requestPostpaid(
    @Body() body: RequestPostpaidTransactionDto,
    @Headers("idempotency-key") rawIdempotencyKey: string | undefined,
    @CurrentUser() user?: AuthPrincipal,
  ) {
    const idempotencyKey = this.requireIdempotencyKey(rawIdempotencyKey);
    const transaction = await this.requestPostpaidTransaction.execute({
      accountId: await requireOwnAccount(this.access, user, body.accountId),
      idempotencyKey,
      ...(body.billingProfileId ? { billingProfileId: body.billingProfileId } : {}),
      details: body.details.map((detail) => ({
        pautaId: detail.pautaId,
        platform: detail.platform,
        amount: Number(detail.amount),
      })),
    });
    this.realtime?.publishPlatforms(transaction.clientId);
    return transaction;
  }

  private requireIdempotencyKey(rawIdempotencyKey: string | undefined): string {
    const idempotencyKey = rawIdempotencyKey?.trim();
    if (!idempotencyKey) {
      throw new ApplicationError("IDEMPOTENCY_KEY_REQUIRED", "La clave de idempotencia es obligatoria");
    }
    if (!idempotencyKeyPattern.test(idempotencyKey)) {
      throw new ApplicationError(
        "INVALID_IDEMPOTENCY_KEY",
        "La clave de idempotencia debe tener entre 8 y 128 caracteres validos",
      );
    }
    return idempotencyKey;
  }
}

