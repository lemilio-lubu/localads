import { ApplicationError } from "../../../common/errors/application.error";
import { Prisma } from "../../../database/prisma-client";

type Database = Pick<Prisma.TransactionClient, "client" | "$executeRaw">;

export type IdentityClaim = Readonly<{
  ruc?: string | null;
  email?: string;
  groupId: string | null;
  exceptClientId?: string;
}>;

export async function assertIdentityAvailable(database: Database, claim: IdentityClaim) {
  const email = claim.email?.trim().toLowerCase();
  const keys = [claim.ruc ? `client-ruc:${claim.ruc}` : null, email ? `client-email:${email}` : null].filter((key): key is string => key !== null).sort();
  for (const key of keys) await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;

  const otherOwner: Prisma.ClientWhereInput = {
    ...(claim.exceptClientId && { id: { not: claim.exceptClientId } }),
    ...(claim.groupId && { OR: [{ groupId: null }, { groupId: { not: claim.groupId } }] }),
  };
  if (claim.ruc && (await database.client.findFirst({ where: { ...otherOwner, ruc: claim.ruc }, select: { id: true } }))) {
    throw new ApplicationError("CLIENT_RUC_EXISTS", "Ya existe un cliente con este RUC", 409);
  }
  if (email && (await database.client.findFirst({ where: { ...otherOwner, email }, select: { id: true } }))) {
    throw new ApplicationError("CLIENT_EMAIL_EXISTS", "Ya existe un cliente con este correo", 409);
  }
}
