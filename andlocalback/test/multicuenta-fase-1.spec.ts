import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import { clientAccessesOf } from "../src/modules/auth/client-access";
import { SessionStateService } from "../src/modules/auth/session-state.service";
import { PrismaClientAdminRepository } from "../src/modules/clients/infrastructure/prisma-client-admin.repository";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { validRuc } from "./ruc-fixture";
import { createEmptyTestDatabase, createTestDatabase, executeSqlFile } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

/* Multicuenta, fase 1: a qué clientes entra una persona lo dicen sus
   membresías, no la copia que guarda AuthUser. Nadie nota el cambio: cada
   usuario cliente actual queda con una membresía, la de su cliente. */

const migrationsDir = resolve(__dirname, "../prisma/migrations");
const target = "20261208010000_membresias_de_cliente";

describe("Multicuenta fase 1 - la migración da a cada usuario cliente su membresía", () => {
  let database: Awaited<ReturnType<typeof createEmptyTestDatabase>>;
  let prisma: PrismaClient;

  beforeAll(async () => {
    database = await createEmptyTestDatabase("multicuenta_migracion");
    const previous = readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name) && name < target).sort();
    for (const name of previous) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
    prisma = testPrismaClient(database.url);

    await prisma.$executeRawUnsafe(`INSERT INTO "Client" ("id", "name", "email", "status", "updatedAt") VALUES ('mig-activo', 'Activo', 'activo@example.test', 'ACTIVE', NOW()), ('mig-baja', 'De baja', 'baja@example.test', 'INACTIVE', NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "AuthUser" ("id", "username", "passwordHash", "role", "clientId", "updatedAt") VALUES
      ('mig-u-activo', 'activo@example.test', 'x', 'CLIENT', 'mig-activo', NOW()),
      ('mig-u-baja', 'baja@example.test', 'x', 'CLIENT', 'mig-baja', NOW()),
      ('mig-u-huerfano', 'huerfano@example.test', 'x', 'CLIENT', NULL, NOW()),
      ('mig-u-gestor', 'gestor@example.test', 'x', 'GESTOR', NULL, NOW())`);

    const pending = readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name) && name >= target).sort();
    for (const name of pending) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await database.drop();
  });

  /* El cliente de baja también la recibe: el acceso lo sigue cortando el
     estado del cliente, y si se reactiva, entra como antes. */
  it("cada usuario cliente con cliente queda con una membresía activa a ese cliente, y nadie más", async () => {
    const memberships = await prisma.clientMembership.findMany({ orderBy: { userId: "asc" }, select: { userId: true, clientId: true, status: true } });
    expect(memberships).toEqual([
      { userId: "mig-u-activo", clientId: "mig-activo", status: "ACTIVE" },
      { userId: "mig-u-baja", clientId: "mig-baja", status: "ACTIVE" },
    ]);
  });
});

describe("Multicuenta fase 1 - acceso por membresías contra la base", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let clients: PrismaClientAdminRepository;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("multicuenta_fase_1");
    prisma = testPrismaClient(testDatabase.url);
    clients = new PrismaClientAdminRepository(prisma as PrismaService);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  const newClient = async (accountType = AccountType.PREPAID) => {
    const username = `u-${randomUUID()}`;
    const client = await clients.create({ name: "Sucursal", email: `${randomUUID()}@example.test`, ruc: validRuc(), accountType, platforms: [AdvertisingPlatform.META], creditDays: accountType === AccountType.POSTPAID ? 15 : 0, creditLimit: accountType === AccountType.POSTPAID ? 500 : 0 }, { username, passwordHash: "scrypt$s$h" }, null);
    const user = await prisma.authUser.findUniqueOrThrow({ where: { username } });
    return { client, user };
  };

  it("al crear un cliente, su usuario nace con la membresía y entra a su cuenta", async () => {
    const { client, user } = await newClient();
    expect(await clientAccessesOf(prisma as PrismaService, user.id)).toEqual([{ clientId: client.id, accountId: client.account.id, accountType: "PREPAGO", name: "Sucursal", company: null }]);
  });

  /* El fallo que corregía la fase 0 deja de poder ocurrir: el tipo sale de la cuenta. */
  it("el tipo de cuenta sale de la cuenta aunque la copia del usuario esté desfasada", async () => {
    const { client, user } = await newClient();
    await prisma.account.update({ where: { id: client.account.id }, data: { type: "POSTPAGO" } });
    await prisma.authUser.update({ where: { id: user.id }, data: { accountType: "PREPAGO" } });
    expect((await clientAccessesOf(prisma as PrismaService, user.id))[0]?.accountType).toBe("POSTPAGO");
  });

  it("una membresía retirada, un cliente de baja o una cuenta inactiva no dan acceso", async () => {
    const revoked = await newClient();
    await prisma.clientMembership.updateMany({ where: { userId: revoked.user.id }, data: { status: "REVOKED", revokedAt: new Date() } });
    expect(await clientAccessesOf(prisma as PrismaService, revoked.user.id)).toEqual([]);

    const inactiveClient = await newClient();
    await prisma.client.update({ where: { id: inactiveClient.client.id }, data: { status: "INACTIVE" } });
    expect(await clientAccessesOf(prisma as PrismaService, inactiveClient.user.id)).toEqual([]);

    const inactiveAccount = await newClient();
    await prisma.account.update({ where: { id: inactiveAccount.client.account.id }, data: { status: "INACTIVE" } });
    expect(await clientAccessesOf(prisma as PrismaService, inactiveAccount.user.id)).toEqual([]);
  });

  it("con varias sucursales, devuelve todas, la más antigua primero", async () => {
    const first = await newClient();
    const second = await newClient(AccountType.POSTPAID);
    await prisma.clientMembership.create({ data: { userId: first.user.id, clientId: second.client.id, createdAt: new Date(Date.now() + 1_000) } });

    expect(await clientAccessesOf(prisma as PrismaService, first.user.id)).toEqual([
      { clientId: first.client.id, accountId: first.client.account.id, accountType: "PREPAGO", name: "Sucursal", company: null },
      { clientId: second.client.id, accountId: second.client.account.id, accountType: "POSTPAGO", name: "Sucursal", company: null },
    ]);
  });

  it("retirar una sucursal corta los tokens de esa sucursal y deja vivos los de la otra", async () => {
    const first = await newClient();
    const second = await newClient();
    await prisma.clientMembership.create({ data: { userId: first.user.id, clientId: second.client.id } });
    const sessions = new SessionStateService(prisma as PrismaService);
    const token = (clientId: string) => ({ userId: first.user.id, role: "CLIENT" as const, tv: 0, clientId });

    expect(await sessions.isCurrent(token(second.client.id))).toBe(true);
    await prisma.clientMembership.update({ where: { userId_clientId: { userId: first.user.id, clientId: second.client.id } }, data: { status: "REVOKED", revokedAt: new Date() } });
    sessions.invalidate(first.user.id);

    expect(await sessions.isCurrent(token(second.client.id))).toBe(false);
    expect(await sessions.isCurrent(token(first.client.id))).toBe(true);
  });

  it("sin ninguna membresía activa, el usuario cliente deja de valer", async () => {
    const { client, user } = await newClient();
    await prisma.clientMembership.updateMany({ where: { userId: user.id }, data: { status: "REVOKED", revokedAt: new Date() } });
    expect(await new SessionStateService(prisma as PrismaService).isCurrent({ userId: user.id, role: "CLIENT", tv: 0, clientId: client.id })).toBe(false);
  });

  it("los usuarios cliente del seed entran por su membresía", async () => {
    expect((await clientAccessesOf(prisma as PrismaService, "auth-prepago"))[0]).toMatchObject({ clientId: "client-001", accountType: "PREPAGO" });
    expect((await clientAccessesOf(prisma as PrismaService, "auth-flex"))[0]).toMatchObject({ clientId: "client-002", accountType: "POSTPAGO" });
  });
});
