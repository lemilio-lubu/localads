import { ClientAccessPolicy } from "../../auth/client-access.policy";
import { Controller, Get, Param, Res, UseFilters } from "@nestjs/common";
import { Response } from "express";
import { GetInvoiceDocument } from "../application/use-cases/get-invoice-document";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { ApplicationErrorFilter } from "./application-error.filter";

/* El PDF de la factura se sirve como los comprobantes: por ID, autenticado,
   sin caché y con la pertenencia comprobada en el caso de uso. */
@Controller("files/invoices")
@UseFilters(ApplicationErrorFilter)
@Roles("ADMIN", "GESTOR", "CLIENT")
export class InvoiceDocumentsController {
  constructor(private readonly getInvoiceDocument: GetInvoiceDocument, private readonly access?: ClientAccessPolicy) {}

  @Get(":invoiceId/content")
  async content(@Param("invoiceId") invoiceId: string, @CurrentUser() user: AuthPrincipal, @Res() response: Response) {
    const document = await this.getInvoiceDocument.execute({
      invoiceId,
      viewer: { userId: user.userId, role: user.role as "ADMIN" | "GESTOR" | "CLIENT", clientIds: await this.branchesOf(user) },
    });
    response.type(document.mimeType);
    response.set({
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(document.filename)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store, max-age=0",
    });
    return response.send(Buffer.from(document.content));
  }

  private async branchesOf(user: AuthPrincipal): Promise<string[]> {
    if (user.role !== "CLIENT") return [];
    if (!this.access) return user.clientId ? [user.clientId] : [];
    return this.access.clientIds(user);
  }
}
