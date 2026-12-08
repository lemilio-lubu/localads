import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { membersOf } from "../../auth/client-access";
import { RecipientDirectoryPort } from "../application/ports/notification.ports";
import { EventSubject, RecipientContext } from "../domain/notification-catalog";

@Injectable()
export class PrismaRecipientDirectory implements RecipientDirectoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async contextFor(subject: EventSubject): Promise<RecipientContext | null> {
    /* La seguridad de una cuenta solo va a su dueño, si sigue activo. */
    if ("userId" in subject) {
      const owner = await this.prisma.authUser.findFirst({ where: { id: subject.userId, status: "ACTIVE" }, select: { id: true } });
      return owner ? { clientId: null, clientName: "", clientUsers: [], managerId: null, adminIds: [] } : null;
    }
    if ("system" in subject) {
      const admins = await this.prisma.authUser.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
      return { clientId: null, clientName: "", clientUsers: [], managerId: null, adminIds: admins.map((admin) => admin.id) };
    }
    if ("clientIds" in subject && subject.clientIds && subject.clientIds.length > 1) return this.companyContext(subject.clientIds);
    const clientId = "clientId" in subject
      ? subject.clientId
      : (await this.prisma.rechargeTransaction.findUnique({ where: { id: subject.transactionId }, select: { clientId: true } }))?.clientId;
    if (!clientId) return null;
    const [client, admins] = await Promise.all([
      this.prisma.client.findUnique({
        where: { id: clientId },
        select: {
          name: true,
          manager: { select: { id: true, status: true } },
          accounts: { where: { status: "ACTIVE" }, orderBy: { id: "asc" }, take: 1, select: { type: true } },
        },
      }),
      this.prisma.authUser.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true } }),
    ]);
    if (!client) return null;
    /* Quien entra a la sucursal por su membresía, como en el resto del portal. */
    const members = await membersOf(this.prisma, [clientId]);
    const accountType = client.accounts[0]?.type ?? null;
    return {
      clientId,
      clientName: client.name,
      clientUsers: members.map((member) => ({ userId: member.userId, accountType, branches: member.branches })),
      /* Un gestor dado de baja no recibe nada: el caso pasa a los admins. */
      managerId: client.manager?.status === "ACTIVE" ? client.manager.id : null,
      adminIds: admins.map((admin) => admin.id),
    };
  }

  /* Una transferencia que pagó varias sucursales de una empresa: avisa a
     quien entra a alguna de ellas, una vez, sin nombrar una sola sucursal
     (el texto las nombra todas). La revisa su gestor si todas son suyas; si
     no, los admins. */
  private async companyContext(clientIds: readonly string[]): Promise<RecipientContext | null> {
    const [clients, admins, members] = await Promise.all([
      this.prisma.client.findMany({
        where: { id: { in: [...clientIds] } },
        select: { id: true, name: true, group: { select: { name: true } }, manager: { select: { id: true, status: true } }, accounts: { where: { status: "ACTIVE" }, orderBy: { id: "asc" }, take: 1, select: { type: true } } },
      }),
      this.prisma.authUser.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true } }),
      membersOf(this.prisma, clientIds),
    ]);
    if (clients.length === 0) return null;
    const byId = new Map(clients.map((client) => [client.id, client]));
    const ordered = clientIds.flatMap((id) => byId.get(id) ?? []);
    const managers = new Set(ordered.map((client) => (client.manager?.status === "ACTIVE" ? client.manager.id : null)));
    const accountType = ordered[0]!.accounts[0]?.type ?? null;
    const seen = new Set<string>();
    return {
      clientId: null,
      clientName: ordered[0]!.group?.name ?? ordered[0]!.name,
      branchNames: ordered.map((client) => client.name),
      clientUsers: members.filter((member) => !seen.has(member.userId) && seen.add(member.userId)).map((member) => ({ userId: member.userId, accountType, branches: member.branches })),
      managerId: managers.size === 1 ? [...managers][0] ?? null : null,
      adminIds: admins.map((admin) => admin.id),
    };
  }
}
