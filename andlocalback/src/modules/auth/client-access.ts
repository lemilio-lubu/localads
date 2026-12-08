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

/* Quién entra a una sucursal: una de las sucursales debe ser de clientIds. */
export type BranchMember = Readonly<{ userId: string; clientId: string; branches: number }>;

/* La pregunta inversa a clientAccessesOf, con las mismas reglas: a quién
   avisar de lo que pasa en estas sucursales. `branches` dice a cuántas entra
   cada persona en total, para nombrar la sucursal solo cuando hace falta. */
export async function membersOf(database: MembershipReader, clientIds: readonly string[]): Promise<BranchMember[]> {
  if (clientIds.length === 0) return [];
  const accessible = { status: "ACTIVE", user: { status: "ACTIVE", role: "CLIENT" }, client: { status: "ACTIVE", accounts: { some: { status: "ACTIVE" } } } } as const;
  const members = await database.clientMembership.findMany({
    where: { ...accessible, clientId: { in: [...clientIds] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { userId: true, clientId: true },
  });
  if (members.length === 0) return [];
  const all = await database.clientMembership.findMany({ where: { ...accessible, userId: { in: [...new Set(members.map((member) => member.userId))] } }, select: { userId: true } });
  const count = new Map<string, number>();
  for (const row of all) count.set(row.userId, (count.get(row.userId) ?? 0) + 1);
  return members.map((member) => ({ ...member, branches: count.get(member.userId) ?? 1 }));
}
