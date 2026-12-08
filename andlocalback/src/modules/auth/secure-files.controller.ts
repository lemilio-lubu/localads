import { clientAccessesOf } from "./client-access";
import { Controller, ForbiddenException, Get, Inject, NotFoundException, Param, Res } from "@nestjs/common";
import { Response } from "express";
import { basename, join } from "node:path";
import { PrismaService } from "../../database/prisma.service";
import { CurrentUser } from "./auth.decorators";
import { AuthPrincipal } from "./auth.types";
import { RECEIPT_OBJECT_STORAGE, ReceiptObjectStorage } from "../storage/receipt-object-storage";
import { SECURITY_AUDIT_LOG, SecurityAuditLog } from "../../common/audit/security-audit.port";

type ReceiptOwner = Readonly<{ clientId: string; client: { managerId: string | null } }>;

/* Quién puede abrir un comprobante:
   - ADMIN, cualquiera.
   - GESTOR, solo los de clientes de su cartera. Fuera de ella responde 404,
     como el resto de recortes por cartera: un 403 confirmaría que existe y
     de quién es. Antes el gestor recibía 403 siempre, porque esta regla es
     anterior a su rol y solo miraba clientId, que un gestor no tiene: veía la
     verificación de su cliente pero no podía abrir la evidencia.
   - CLIENT, solo los de sus sucursales (403 si no). */
async function assertCanRead(user: AuthPrincipal, owner: ReceiptOwner, database: PrismaService) {
  if (user.role === "ADMIN") return;
  if (user.role === "GESTOR") {
    if (owner.client.managerId !== user.userId) throw new NotFoundException("Comprobante no encontrado");
    return;
  }
  const branches = user.role === "CLIENT" ? await clientAccessesOf(database, user.userId) : [];
  if (!branches.some((branch) => branch.clientId === owner.clientId)) throw new ForbiddenException("No puedes consultar este comprobante");
}

/* El dueño de la transferencia es su cliente, cubra uno o varios pagos. */
const ownerSelect = { clientId: true, client: { select: { managerId: true } } } as const;

@Controller("files")
export class SecureFilesController {
  constructor(
    private readonly database: PrismaService,
    @Inject(RECEIPT_OBJECT_STORAGE) private readonly storage: ReceiptObjectStorage,
    @Inject(SECURITY_AUDIT_LOG) private readonly audit: SecurityAuditLog,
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
    try { await assertCanRead(user, receipt, this.database); }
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
