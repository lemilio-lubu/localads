import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { ManagerScope, clientOwnershipWhere } from "../../../common/access/manager-scope";
import { ApplicationError } from "../../../common/errors/application.error";
import { Prisma } from "../../../database/prisma-client";
import { PrismaService } from "../../../database/prisma.service";
import { CompanyChanges, CompanyNames, CompanyRepository, CompanyView } from "../application/ports/company.repository";
import { PreparedCredentials } from "../application/ports/client-credentials.port";
import { ClientProfileInput } from "../domain/client-profile";
import { clientInclude, createClientRecord, handlePersistenceError, toClientView } from "./prisma-client-admin.repository";

type Database = Prisma.TransactionClient;

/* Quien entra a la empresa: los usuarios cliente con membresía activa a
   alguna de sus sucursales. Hoy es una sola persona por empresa. */
async function accessUsers(database: Pick<Database, "authUser">, companyId: string) {
  return database.authUser.findMany({
    where: { role: "CLIENT", memberships: { some: { status: "ACTIVE", client: { groupId: companyId } } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, username: true },
  });
}

/* Una sola persona: si un día hubiera dos, cambiar el correo o la clave de
   «la empresa» ya no diría a quién, y se rechaza en vez de adivinar. */
async function soleAccessUser(database: Pick<Database, "authUser">, companyId: string) {
  const users = await accessUsers(database, companyId);
  if (users.length > 1) throw new ApplicationError("COMPANY_ACCESS_AMBIGUOUS", "La empresa tiene más de una persona con acceso. Cámbialo desde cada persona.", 409);
  return users[0] ?? null;
}

@Injectable()
export class PrismaCompanyRepository implements CompanyRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(names: CompanyNames, branches: readonly ClientProfileInput[], credentials: Pick<PreparedCredentials, "username" | "passwordHash">, managerId: string | null) {
    try {
      const companyId = await this.prisma.$transaction(async (database) => {
        const company = await database.clientGroup.create({ data: { id: randomUUID(), name: names.name, legalName: names.legalName } });
        const created = [];
        for (const [index, branch] of branches.entries()) created.push(await createBranchRecord(database, branch, managerId, company.id, index));
        const first = created[0]!;
        /* clientId y accountId del usuario son la copia antigua (fase 6): se
           quedan con la primera sucursal. Lo que vale son las membresías. */
        const user = await database.authUser.create({
          data: {
            username: credentials.username,
            passwordHash: credentials.passwordHash,
            role: "CLIENT",
            clientId: first.id,
            accountId: first.accounts[0]!.id,
            accountType: first.accounts[0]!.type,
            status: "ACTIVE",
            mustChangePassword: true,
          },
        });
        await database.clientMembership.createMany({ data: created.map((client) => ({ userId: user.id, clientId: client.id })) });
        return company.id;
      }, { timeout: 20_000 });
      return (await this.findById(companyId, {}))!;
    } catch (error) {
      handlePersistenceError(error);
    }
  }

  async convert(clientId: string, names: CompanyNames, branchName?: string) {
    const companyId = await this.prisma.$transaction(async (database) => {
      const client = await database.client.findUnique({ where: { id: clientId }, select: { groupId: true } });
      if (!client) return null;
      if (client.groupId) throw new ApplicationError("CLIENT_ALREADY_IN_COMPANY", "Este cliente ya es sucursal de una empresa", 409);
      const company = await database.clientGroup.create({ data: { id: randomUUID(), name: names.name, legalName: names.legalName } });
      /* Solo si sigue suelto: dos conversiones a la vez no crean dos empresas
         para el mismo cliente. */
      const moved = await database.client.updateMany({ where: { id: clientId, groupId: null }, data: { groupId: company.id, ...(branchName?.trim() && { name: branchName.trim() }) } });
      if (moved.count !== 1) throw new ApplicationError("CLIENT_ALREADY_IN_COMPANY", "Este cliente ya es sucursal de una empresa", 409);
      return company.id;
    });
    return companyId ? this.findById(companyId, {}) : null;
  }

  async addBranch(companyId: string, profile: ClientProfileInput, managerId: string | null) {
    try {
      const record = await this.prisma.$transaction(async (database) => {
        /* Candado de la fila: una persona que se suma a la vez que la sucursal
           no se queda sin ella. */
        const locked = await database.$queryRaw<{ id: string }[]>`SELECT "id" FROM "ClientGroup" WHERE "id" = ${companyId} FOR UPDATE`;
        if (!locked.length) throw new ApplicationError("COMPANY_NOT_FOUND", "La empresa no existe", 404);
        const users = await accessUsers(database, companyId);
        const created = await createClientRecord(database, profile, managerId, companyId);
        if (users.length) await database.clientMembership.createMany({ data: users.map((user) => ({ userId: user.id, clientId: created.id })) });
        return created;
      });
      return toClientView(record);
    } catch (error) {
      handlePersistenceError(error);
    }
  }

  async findById(companyId: string, scope: ManagerScope): Promise<CompanyView | null> {
    const ownership = clientOwnershipWhere(scope) as Prisma.ClientWhereInput;
    const company = await this.prisma.clientGroup.findFirst({
      where: { id: companyId, clients: { some: ownership } },
      include: { clients: { where: ownership, include: clientInclude, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }, _count: { select: { clients: true } } },
    });
    if (!company) return null;
    const [access] = await accessUsers(this.prisma, companyId);
    return {
      id: company.id,
      name: company.name,
      legalName: company.legalName,
      accessUsername: access?.username ?? null,
      /* Todas sus sucursales están en el alcance de quien consulta. */
      manageable: company.clients.length === company._count.clients,
      createdAt: company.createdAt.toISOString(),
      branches: company.clients.map(toClientView),
    };
  }

  async update(companyId: string, changes: CompanyChanges) {
    try {
      return await this.prisma.$transaction(async (database) => {
        const company = await database.clientGroup.findUnique({ where: { id: companyId }, select: { id: true } });
        if (!company) return false;
        if (changes.name !== undefined || changes.legalName !== undefined) {
          await database.clientGroup.update({ where: { id: companyId }, data: { ...(changes.name !== undefined && { name: changes.name }), ...(changes.legalName !== undefined && { legalName: changes.legalName }) } });
        }
        if (changes.accessUsername !== undefined) {
          const user = await soleAccessUser(database, companyId);
          if (!user) throw new ApplicationError("COMPANY_LOGIN_NOT_FOUND", "La empresa no tiene acceso al portal", 409);
          const username = changes.accessUsername.trim().toLowerCase();
          /* El correo es con lo que entra: cambiarlo cierra las sesiones
             abiertas, igual que cuando lo cambia la propia persona. */
          if (username !== user.username) {
            await database.authUser.update({ where: { id: user.id }, data: { username, tokenVersion: { increment: 1 } } });
            await database.refreshSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
          }
        }
        return true;
      });
    } catch (error) {
      handlePersistenceError(error);
    }
  }

  async resetPassword(companyId: string, username: string, passwordHash: string) {
    return this.prisma.$transaction(async (database) => {
      const user = await soleAccessUser(database, companyId);
      if (!user || user.username !== username) return false;
      await database.authUser.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: true, tokenVersion: { increment: 1 }, failedLoginCount: 0, lockedUntil: null } });
      await database.refreshSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      return true;
    });
  }
}

/* Un RUC o correo ya usado por otro dueño dice en qué sucursal del alta está,
   para que la pantalla abra esa y marque su campo. */
async function createBranchRecord(database: Prisma.TransactionClient, profile: ClientProfileInput, managerId: string | null, companyId: string, index: number) {
  try {
    return await createClientRecord(database, profile, managerId, companyId);
  } catch (error) {
    const field = error instanceof ApplicationError && ({ CLIENT_RUC_EXISTS: "ruc", CLIENT_EMAIL_EXISTS: "email" } as Record<string, string>)[error.code];
    if (!field) throw error;
    throw new ApplicationError(error.code, error.message, error.status, { branch: index, field });
  }
}
