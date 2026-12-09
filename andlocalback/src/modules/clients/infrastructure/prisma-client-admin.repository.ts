import { Injectable } from "@nestjs/common";
import { Prisma } from "../../../database/prisma-client";
import { randomUUID } from "node:crypto";
import { ManagerScope, clientOwnershipWhere } from "../../../common/access/manager-scope";
import { ApplicationError } from "../../../common/errors/application.error";
import { appendBusinessEvents } from "../../../common/events/outbox";
import { uniqueViolation } from "../../../database/unique-violation";
import { assertIdentityAvailable } from "./client-identity";
import { PrismaService } from "../../../database/prisma.service";
import { AdminClientDetailView, AdminClientView, ClientAdminRepository, ClientPlatformSummary, UpdateClientInput } from "../application/ports/client-admin.repository";
import { PreparedCredentials } from "../application/ports/client-credentials.port";
import { ClientProfileInput } from "../domain/client-profile";
import { generatePaymentReference } from "../domain/payment-reference";
import { AccountType, AdvertisingPlatform } from "../../recharges/domain/recharge.types";
import { pausePlatformDetails } from "../../recharges/infrastructure/persistence/platform-lifecycle";

export const clientInclude = {
  pautas: true,
  accounts: true,
  // El gestor responsable se muestra en la fila de Clientes; solo hace falta
  // como quien lo lee, no el registro entero.
  manager: { select: { id: true, username: true } },
  group: { select: { id: true, name: true, _count: { select: { clients: true } } } },
  // "Recargado" = lo que efectivamente llegó a las pautas: monto de pauta de
  // las transacciones completadas, sin comisiones ni impuestos. El pago abierto
  // de las no rechazadas da el vencimiento que alimenta la cuenta atrás del plazo.
  rechargeTransactions: {
    where: { rechargeStatus: { not: "REJECTED" } },
    select: { pautaAmount: true, rechargeStatus: true, payment: { select: { status: true, dueDate: true } } },
  },
};

/* Mismos estados de pago abierto que usa el detalle del cliente. */
const OPEN_PAYMENT_STATUSES = ["PENDING", "IN_CREDIT", "OVERDUE", "UNDER_REVIEW"];

export type ClientRecord = Prisma.ClientGetPayload<{ include: typeof clientInclude }>;

/* Sin recorte ni filtro el where queda vacio y la consulta devuelve todo: ese
   es el admin. Con managerId sale la cartera de ese gestor; con `unassigned`,
   el cubo de clientes sin dueno. */
const managerWhere = (scope: ManagerScope): Prisma.ClientWhereInput => clientOwnershipWhere(scope) as Prisma.ClientWhereInput;

@Injectable()
export class PrismaClientAdminRepository implements ClientAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: ClientProfileInput, credentials: Pick<PreparedCredentials, "username" | "passwordHash">, managerId: string | null = null) {
    try {
      /* Cliente, cuenta, pautas y usuario en una sola transaccion: si el
         UNIQUE de username choca, no queda un cliente sin acceso a medias. */
      const record = await this.prisma.$transaction(async (database) => {
        const created = await createClientRecord(database, input, managerId, null);
        const user = await database.authUser.create({
          data: {
            username: credentials.username,
            passwordHash: credentials.passwordHash,
            role: "CLIENT",
            clientId: created.id,
            accountId: created.accounts[0]!.id,
            accountType: input.accountType,
            status: "ACTIVE",
            mustChangePassword: true,
          },
        });
        /* Sin membresía el usuario no entra (client-access): se crea con él. */
        await database.clientMembership.create({ data: { userId: user.id, clientId: created.id } });
        return created;
      });
      return toClientView(record);
    } catch (error) {
      handlePersistenceError(error);
    }
  }

  async list(scope: ManagerScope) {
    const records = await this.prisma.client.findMany({ where: managerWhere(scope), include: clientInclude, orderBy: { createdAt: "desc" } });
    return records.map((record) => toClientView(record));
  }

  /* findFirst y no findUnique: con el recorte del gestor la busqueda deja de
     ser por clave unica, y un cliente ajeno devuelve null, no el registro. */
  async findById(id: string, scope: ManagerScope) {
    const record = await this.prisma.client.findFirst({ where: { id, ...managerWhere(scope) }, include: clientInclude });
    return record ? toClientView(record) : null;
  }

  async findDetail(id: string, scope: ManagerScope): Promise<AdminClientDetailView | null> {
    const view = await this.findById(id, scope);
    if (!view) return null;
    /* Un cliente tiene pocas recargas: una consulta de sus detalles no
       rechazados y se agrega en memoria. */
    const details = await this.prisma.transactionDetail.findMany({
      where: { transaction: { clientId: id, rechargeStatus: { not: "REJECTED" } } },
      select: { platformSnapshot: true, requestedAmount: true },
    });
    const platformSummary: ClientPlatformSummary[] = (["META", "GOOGLE", "TIKTOK"] as const).map((platform) => {
      const own = details.filter((detail) => detail.platformSnapshot === platform);
      return {
        platform: platform as AdvertisingPlatform,
        requested: own.reduce((total, detail) => total.add(detail.requestedAmount), new Prisma.Decimal(0)).toNumber(),
        operations: own.length,
      };
    });
    return { ...view, platformSummary };
  }

  async update(id: string, input: UpdateClientInput) {
    const current = await this.prisma.client.findUnique({ where: { id }, include: { accounts: true } });
    const account = current?.accounts[0];
    if (!current || !account) return null;

    try {
      await this.prisma.$transaction(async (database) => {
        if (input.ruc !== undefined || input.email !== undefined) {
          await assertIdentityAvailable(database, { ruc: input.ruc, email: input.email, groupId: current.groupId, exceptClientId: id });
        }
        await database.client.update({
          where: { id },
          data: {
            ...(input.name !== undefined && { name: input.name.trim() }),
            ...(input.email !== undefined && { email: input.email.trim().toLowerCase() }),
            ...(input.ruc !== undefined && { ruc: input.ruc }),
            ...(input.address !== undefined && { address: input.address }),
            ...(input.phone !== undefined && { phone: input.phone }),
            ...(input.status !== undefined && { status: input.status }),
          },
        });
        /* El correo es el usuario de acceso del cliente suelto: si cambia, el
           usuario lo sigue en la misma transaccion para que el cliente entre
           con su correo actual y no con uno que ya no es suyo. En una sucursal
           es solo el de facturacion: el acceso es el de la empresa y se cambia
           desde ella. */
        if (input.email !== undefined && !current.groupId) {
          await database.authUser.updateMany({ where: { clientId: id, role: "CLIENT" }, data: { username: input.email.trim().toLowerCase() } });
        }
        await database.account.update({
          where: { id: account.id },
          data: {
            ...(input.accountType !== undefined && { type: input.accountType }),
            ...(input.creditDays !== undefined && { creditDays: input.creditDays }),
            ...(input.creditLimit !== undefined && { creditLimit: new Prisma.Decimal(input.creditLimit) }),
            ...(input.status !== undefined && { status: input.status }),
          },
        });
        /* El usuario guarda una copia del tipo de cuenta, que viaja en su
           token y decide su portada y los enlaces de sus avisos. Al pasar de
           prepago a pospago (o al revés) no se actualizaba, y el cliente
           seguía tratado con el tipo anterior. Va en la misma transacción. */
        if (input.accountType !== undefined) {
          await database.authUser.updateMany({ where: { clientId: id, role: "CLIENT" }, data: { accountType: input.accountType } });
        }
        if (input.platforms) {
          const version = await database.client.updateMany({
            where: { id, platformsVersion: input.expectedPlatformsVersion ?? current.platformsVersion },
            data: { platformsVersion: { increment: 1 } },
          });
          if (version.count !== 1) throw new ApplicationError("PLATFORMS_CHANGED", "Las plataformas cambiaron. Cierra y vuelve a abrir el cliente antes de guardar", 409);
          const pautas = await database.pauta.findMany({ where: { clientId: id } });
          const actorId = input.administratorId ?? "system";
          for (const pauta of pautas) {
            if (pauta.status !== "ACTIVE" || input.platforms.includes(pauta.platform as AdvertisingPlatform)) continue;
            await database.pauta.update({ where: { id: pauta.id }, data: { status: "INACTIVE", version: { increment: 1 } } });
            await pausePlatformDetails(database, id, pauta.id, actorId);
            await database.platformLifecycleAudit.create({ data: { clientId: id, pautaId: pauta.id, action: "DEACTIVATE", actorId } });
          }
          for (const platform of input.platforms) {
            const existing = pautas.find((pauta) => pauta.platform === platform);
            if (existing?.status === "SUSPENDED") throw new ApplicationError("PAUTA_SUSPENDED", "La plataforma está suspendida y requiere revisión administrativa", 409);
            if (existing?.status === "ACTIVE") continue;
            const pending = await database.campaignActivationRequest.findFirst({ where: { clientId: id, platform, status: { in: ["PENDING", "IN_REVIEW"] } } });
            const pauta = await database.pauta.upsert({
              where: { clientId_platform: { clientId: id, platform } },
              create: { id: randomUUID(), clientId: id, platform, status: "ACTIVE", activatedAt: new Date(), externalAccountId: pending?.externalAccountId },
              update: { status: "ACTIVE", externalAccountId: existing?.externalAccountId ?? pending?.externalAccountId, activatedAt: existing?.activatedAt ?? new Date(), version: { increment: 1 } },
            });
            await database.campaignActivationRequest.updateMany({
              where: { clientId: id, platform, status: { in: ["PENDING", "IN_REVIEW"] } },
              data: { status: "APPROVED", pautaId: pauta.id, activeRequestKey: null, reviewedBy: actorId, reviewedAt: new Date(), version: { increment: 1 } },
            });
            await database.platformLifecycleAudit.create({ data: { clientId: id, pautaId: pauta.id, action: existing ? "REACTIVATE" : "ACTIVATE", actorId } });
          }
        }
      });
      return this.findById(id, {});
    } catch (error) {
      handlePersistenceError(error);
    }
  }

  async assignManager(id: string, managerId: string | null) {
    if (managerId) {
      const manager = await this.prisma.authUser.findFirst({ where: { id: managerId, role: "GESTOR", status: "ACTIVE" }, select: { id: true } });
      if (!manager) return undefined;
    }
    const updated = await this.prisma.$transaction(async (database) => {
      const previous = await database.client.findUnique({ where: { id }, select: { managerId: true } });
      if (!previous) return 0;
      await database.client.update({ where: { id }, data: { managerId } });
      /* Solo si cambia de manos: reasignar al mismo gestor no es noticia. */
      if (managerId && previous.managerId !== managerId) await appendBusinessEvents(database, { type: "client.manager_assigned", clientId: id, managerId });
      return 1;
    });
    return updated === 1 ? this.findById(id, {}) : null;
  }

  async deactivate(id: string) {
    const current = await this.prisma.client.findUnique({ where: { id } });
    if (!current) return null;
    await this.prisma.$transaction([
      this.prisma.client.update({ where: { id }, data: { status: "INACTIVE" } }),
      this.prisma.account.updateMany({ where: { clientId: id }, data: { status: "INACTIVE" } }),
    ]);
    return this.findById(id, {});
  }

  async findLoginUsername(id: string) {
    const user = await this.prisma.authUser.findFirst({ where: { clientId: id, role: "CLIENT" }, select: { username: true }, orderBy: { createdAt: "asc" } });
    return user?.username ?? null;
  }

  async companyOf(id: string) {
    const client = await this.prisma.client.findUnique({ where: { id }, select: { group: { select: { id: true, name: true } } } });
    return client?.group ?? null;
  }

  async resetPassword(id: string, username: string, passwordHash: string) {
    /* El usuario se busca por nombre y cliente a la vez: si entre la lectura y
       la escritura cambiara de dueno, no se toca la clave de otro. */
    return this.prisma.$transaction(async (database) => {
      const user = await database.authUser.findFirst({ where: { username, clientId: id, role: "CLIENT" }, select: { id: true } });
      if (!user) return false;
      await database.authUser.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: true, tokenVersion: { increment: 1 }, failedLoginCount: 0, lockedUntil: null } });
      await database.refreshSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      return true;
    });
  }
}

/* Único punto que da de alta un cliente con su cuenta y sus pautas, suelto o
   como sucursal de una empresa. Quien llama crea o reparte el acceso. */
export async function createClientRecord(database: Prisma.TransactionClient, input: ClientProfileInput, managerId: string | null, groupId: string | null) {
  /* El gestor se comprueba dentro de la transaccion: si entre la
     validacion y el alta lo dieran de baja, el cliente no nace colgando
     de una cartera inactiva. */
  if (managerId) {
    const manager = await database.authUser.findFirst({ where: { id: managerId, role: "GESTOR", status: "ACTIVE" }, select: { id: true } });
    if (!manager) throw new ApplicationError("MANAGER_NOT_ACTIVE", "El gestor no existe o no esta activo", 409);
  }
  await assertIdentityAvailable(database, { ruc: input.ruc, email: input.email, groupId });
  return database.client.create({
    data: {
      id: randomUUID(),
      name: input.name.trim(),
      ruc: input.ruc,
      address: input.address ?? null,
      phone: input.phone ?? null,
      paymentReference: generatePaymentReference(),
      email: input.email.trim().toLowerCase(),
      status: "ACTIVE",
      managerId,
      groupId,
      pautas: {
        create: input.platforms.map((platform) => ({
          id: randomUUID(),
          platform,
          status: "ACTIVE",
          currentBalance: new Prisma.Decimal(0),
          activatedAt: new Date(),
        })),
      },
      accounts: {
        create: {
          id: randomUUID(),
          status: "ACTIVE",
          type: input.accountType,
          creditDays: input.accountType === "PREPAGO" ? 0 : input.creditDays,
          creditLimit: new Prisma.Decimal(input.accountType === "PREPAGO" ? 0 : input.creditLimit ?? 0),
        },
      },
    },
    include: clientInclude,
  });
}

export function toClientView(record: ClientRecord): AdminClientView {
  const account = record.accounts[0];
  if (!account) throw new ApplicationError("ACCOUNT_NOT_FOUND", "El cliente no tiene una cuenta asociada", 409);
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    ruc: record.ruc,
    address: record.address,
    phone: record.phone,
    manager: record.manager ? { id: record.manager.id, username: record.manager.username } : null,
    company: record.group ? { id: record.group.id, name: record.group.name, branches: record.group._count.clients } : null,
    status: record.status as "ACTIVE" | "INACTIVE",
    createdAt: record.createdAt.toISOString(),
    platformsVersion: record.platformsVersion,
    account: {
      id: account.id,
      type: account.type as AccountType,
      status: account.status as "ACTIVE" | "INACTIVE",
      creditDays: account.creditDays,
      creditLimit: account.creditLimit.toNumber(),
      platforms: record.pautas.filter((pauta) => pauta.status === "ACTIVE").map((pauta) => pauta.platform as AdvertisingPlatform),
    },
    /* El pago abierto más antiguo, no el de la última recarga. */
    nextDueDate: record.rechargeTransactions
      .flatMap((transaction) => (transaction.payment?.dueDate && OPEN_PAYMENT_STATUSES.includes(transaction.payment.status) ? [transaction.payment.dueDate] : []))
      .sort((a, b) => a.getTime() - b.getTime())[0]?.toISOString() ?? null,
    totalRecharged: record.rechargeTransactions
      .filter((transaction) => transaction.rechargeStatus === "COMPLETED")
      .reduce((total, transaction) => total.add(transaction.pautaAmount), new Prisma.Decimal(0))
      .toNumber(),
  };
}
export function handlePersistenceError(error: unknown): never {
  const target = uniqueViolation(error);
  if (target !== null) {
    /* El RUC y el correo del cliente ya no son UNIQUE (client-identity.ts):
       el que queda es el usuario de acceso. */
    if (target.includes("username")) throw new ApplicationError("USERNAME_TAKEN", "Ya existe un acceso con este correo", 409);
  }
  throw error;
}
