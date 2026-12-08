import type { PrismaService } from "../../database/prisma.service";

/* La cuenta de un cliente a la que una persona tiene acceso. */
export type ClientAccess = Readonly<{ clientId: string; accountId: string; accountType: string; name: string; company: string | null }>;

type MembershipReader = Pick<PrismaService, "clientMembership">;

/* Único punto que responde «a qué clientes entra esta persona»: membresías
   activas cuyo cliente y cuya cuenta siguen activos. Lo usan el inicio de
   sesión, la renovación y la revalidación de cada token, así que retirar una
   membresía o dar de baja un cliente corta el acceso desde un solo sitio.
   Orden estable (la más antigua primero): mientras el token lleve un solo
   cliente, la primera es la de siempre para quien ya tenía acceso. */
export async function clientAccessesOf(database: MembershipReader, userId: string): Promise<ClientAccess[]> {
  const memberships = await database.clientMembership.findMany({
    where: { userId, status: "ACTIVE", client: { status: "ACTIVE" } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { clientId: true, client: { select: { name: true, group: { select: { name: true } }, accounts: { where: { status: "ACTIVE" }, orderBy: { id: "asc" }, take: 1, select: { id: true, type: true } } } } },
  });
  return memberships.flatMap((membership) => membership.client.accounts.map((account) => ({ clientId: membership.clientId, accountId: account.id, accountType: account.type, name: membership.client.name, company: membership.client.group?.name ?? null })));
}
