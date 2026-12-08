import { Controller, ForbiddenException, Get, Inject, NotFoundException, Param, Res } from "@nestjs/common";
import { Response } from "express";
import { basename, join } from "node:path";
import { PrismaService } from "../../database/prisma.service";
import { CurrentUser } from "./auth.decorators";
import { AuthPrincipal } from "./auth.types";
import { RECEIPT_OBJECT_STORAGE, ReceiptObjectStorage } from "../storage/receipt-object-storage";
import { SECURITY_AUDIT_LOG, SecurityAuditLog } from "../../common/audit/security-audit.port";
import { receiptOwnershipWhere } from "../../common/access/manager-scope";
import { Prisma } from "../../database/prisma-client";
import { ClientAccessPolicy } from "./client-access.policy";

/* Quién puede abrir un comprobante:
   - ADMIN, cualquiera.
   - GESTOR, solo si todas las sucursales que paga son de su cartera, la
     misma regla que la lista y la decisión (receiptOwnershipWhere). Fuera de
     ella responde 404, como el resto de recortes por cartera: un 403
     confirmaría que existe y de quién es.
   - CLIENT, solo los de sus sucursales (403 si no). Lo decide
     ClientAccessPolicy, como en el resto del portal. */
async function assertCanRead(user: AuthPrincipal, receipt: Readonly<{ id: string; clientId: string }>, database: PrismaService, access: ClientAccessPolicy) {
  if (user.role === "ADMIN") return;
  if (user.role === "GESTOR") {
    const owned = await database.paymentReceipt.findFirst({ where: { id: receipt.id, ...(receiptOwnershipWhere({ managerId: user.userId }) as Prisma.PaymentReceiptWhereInput) }, select: { id: true } });
    if (!owned) throw new NotFoundException("Comprobante no encontrado");
    return;
  }
  const branches = user.role === "CLIENT" ? await access.clientIds(user).catch(() => []) : [];
  if (!branches.includes(receipt.clientId)) throw new ForbiddenException("No puedes consultar este comprobante");
}

/* El dueño de la transferencia es su cliente, cubra uno o varios pagos. */
const ownerSelect = { id: true, clientId: true } as const;

@Controller("files")
export class SecureFilesController {
  constructor(
    private readonly database: PrismaService,
    @Inject(RECEIPT_OBJECT_STORAGE) private readonly storage: ReceiptObjectStorage,
    @Inject(SECURITY_AUDIT_LOG) private readonly audit: SecurityAuditLog,
    private readonly access: ClientAccessPolicy,
  ) {}

  @Get("receipts/:receiptId/content")
  async receiptContent(@Param("receiptId") receiptId: string, @CurrentUser() user: AuthPrincipal, @Res() response: Response) {
    const receipt = await this.database.paymentReceipt.findUnique({
      where: { id: receiptId },
      select: {
        originalName: true,
        mimeType: true,
        url: true,
        ...ownerSelect,
      },
    });
    if (!receipt) throw new NotFoundException("Comprobante no encontrado");
    /* Quien abre un comprobante bancario, y quien lo intenta sin permiso. */
    const target = { type: "RECEIPT", id: receiptId } as const;
    try { await assertCanRead(user, receipt, this.database, this.access); }
    catch (error) { await this.audit.record({ action: "RECEIPT_ACCESS_DENIED", outcome: "DENIED", actorUserId: user.userId, target, detail: { role: user.role } }); throw error; }
    await this.audit.record({ action: "RECEIPT_VIEWED", outcome: "SUCCESS", actorUserId: user.userId, target, detail: { role: user.role } });
    return this.sendReceipt(response, receipt.url, receipt.originalName, receipt.mimeType);
  }

  private async sendReceipt(response: Response, storedUrl: string, originalName: string, storedMimeType: string | undefined) {
    if (storedUrl.startsWith("r2://")) {
      const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
      if (storedMimeType && !allowedMimeTypes.has(storedMimeType)) throw new NotFoundException("Formato de comprobante no permitido");
      const body = await this.storage.get(storedUrl.slice("r2://".length));
      if (storedMimeType) response.type(storedMimeType);
      response.set({
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(originalName)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store, max-age=0",
      });
      return response.send(body);
    }
    const filename = basename(storedUrl);
    if (!/^[A-Za-z0-9._-]+$/.test(filename) || !storedUrl.startsWith("/uploads/receipts/")) throw new NotFoundException();
    const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
    if (storedMimeType && !allowedMimeTypes.has(storedMimeType)) throw new NotFoundException("Formato de comprobante no permitido");
    if (storedMimeType) response.type(storedMimeType);
    response.set({
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(originalName)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store, max-age=0",
    });
    return response.sendFile(filename, { root: join(process.cwd(), "uploads", "receipts") });
  }
}
