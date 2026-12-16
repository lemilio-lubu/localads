import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma.service";
import { isAuthRole } from "../../auth/auth.types";
import { EmailRecipient, EmailRecipientDirectoryPort } from "../application/ports/email.ports";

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
