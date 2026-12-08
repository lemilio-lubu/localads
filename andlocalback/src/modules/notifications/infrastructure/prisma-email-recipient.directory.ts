import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { isAuthRole } from "../../auth/auth.types";
import { EmailRecipient, EmailRecipientDirectoryPort } from "../application/ports/email.ports";

/* Solo usuarios activos de clientes activos. El equipo no recibe correo de
   avisos (decidido el 2026-11-25).

   Adónde va, según sus membresías:
   - quien entra a una empresa recibe todo en su correo de acceso, con el
     nombre de la sucursal en cada aviso (decidido el 2026-12-07, P6): el
     correo de cada sucursal es solo para sus facturas;
   - quien entra a un cliente suelto, en el correo de ese cliente, como
     siempre. */
@Injectable()
export class PrismaEmailRecipientDirectory implements EmailRecipientDirectoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async forUsers(userIds: readonly string[]): Promise<readonly EmailRecipient[]> {
    if (userIds.length === 0) return [];
    const users = await this.prisma.authUser.findMany({
      where: { id: { in: [...userIds] }, role: "CLIENT", status: "ACTIVE" },
      select: {
        id: true,
        role: true,
        username: true,
        memberships: {
          where: { status: "ACTIVE", client: { status: "ACTIVE" } },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { client: { select: { email: true, name: true, group: { select: { name: true } } } } },
        },
      },
    });
    return users.flatMap((user): EmailRecipient[] => {
      if (!isAuthRole(user.role)) return [];
      const company = user.memberships.find((membership) => membership.client.group)?.client.group;
      if (company) return [{ userId: user.id, role: user.role, email: user.username, name: company.name }];
      const client = user.memberships[0]?.client;
      return client ? [{ userId: user.id, role: user.role, email: client.email, name: client.name }] : [];
    });
  }
}
