import { ApplicationError } from "../../../common/errors/application.error";
import { Prisma } from "../../../database/prisma-client";

/* Único punto que decide si un RUC o un correo de facturación están libres.

   Antes lo decía un UNIQUE de la base. Con empresas, las sucursales comparten
   el RUC de la empresa y pueden repetir el correo, así que la regla pasa a
   ser «nadie de otro dueño lo usa». Otro dueño es un cliente suelto o una
   sucursal de otra empresa.

   Se llama dentro de la transacción que escribe. El candado por valor
   (pg_advisory_xact_lock) hace que dos altas con el mismo RUC esperen la una
   a la otra: la segunda ya ve a la primera y se rechaza, como hacía el
   UNIQUE. Se suelta solo al terminar la transacción. */

type Database = Pick<Prisma.TransactionClient, "client" | "$executeRaw">;

export type IdentityClaim = Readonly<{
  ruc?: string | null;
  email?: string;
  /* La empresa que lo reclama; null para un cliente suelto. */
  groupId: string | null;
  /* Al editar, el propio cliente no cuenta como otro dueño. */
  exceptClientId?: string;
}>;

export async function assertIdentityAvailable(database: Database, claim: IdentityClaim) {
  const email = claim.email?.trim().toLowerCase();
  /* Orden fijo de los candados: dos transacciones que piden los mismos no se
     bloquean en cruz. */
  const keys = [claim.ruc ? `client-ruc:${claim.ruc}` : null, email ? `client-email:${email}` : null].filter((key): key is string => key !== null).sort();
  for (const key of keys) await database.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;

  /* Un NOT sobre groupId dejaría fuera a los sueltos (NULL); por eso el OR. */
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
