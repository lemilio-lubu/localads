import { Controller, Get, Param, Query, Res, UseFilters } from "@nestjs/common";
import { Response } from "express";
import { ClientAccessPolicy } from "../../auth/client-access.policy";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { DownloadPaymentDocuments, PaymentDocumentsArchive } from "../application/use-cases/download-payment-documents";
import { ApplicationErrorFilter } from "./application-error.filter";

function sendArchive(response: Response, archive: PaymentDocumentsArchive) {
  response.type(archive.mimeType);
  response.set({
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(archive.filename)}`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store, max-age=0",
  });
  return response.send(Buffer.from(archive.content));
}

@Controller("me/payments")
@UseFilters(ApplicationErrorFilter)
@Roles("CLIENT")
export class ClientPaymentDocumentsController {
  constructor(private readonly download: DownloadPaymentDocuments, private readonly access: ClientAccessPolicy) {}

  @Get(":receiptId/documents")
  async documents(@Param("receiptId") receiptId: string, @Query("clientId") clientId: string | undefined, @CurrentUser() user: AuthPrincipal, @Res() response: Response) {
    const archive = await this.download.execute({ receiptId, viewer: { userId: user.userId, role: "CLIENT", clientIds: await this.access.clientIds(user, clientId?.trim() || undefined) } });
    return sendArchive(response, archive);
  }
}

@Controller("admin/payments")
@UseFilters(ApplicationErrorFilter)
@Roles("ADMIN", "GESTOR")
export class AdminPaymentDocumentsController {
  constructor(private readonly download: DownloadPaymentDocuments) {}

  @Get(":receiptId/documents")
  async documents(@Param("receiptId") receiptId: string, @CurrentUser() user: AuthPrincipal, @Res() response: Response) {
    const archive = await this.download.execute({ receiptId, viewer: { userId: user.userId, role: user.role === "GESTOR" ? "GESTOR" : "ADMIN", clientIds: [] } });
    return sendArchive(response, archive);
  }
}
