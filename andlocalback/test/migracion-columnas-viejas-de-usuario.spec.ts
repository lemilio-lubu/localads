import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { createEmptyTestDatabase, executeSqlFile } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

const migrationsDir = resolve(__dirname, "../prisma/migrations");
const target = "20261216000000_columnas_viejas_de_usuario";
const migrations = () => readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name)).sort();

describe("migración que quita las columnas viejas de AuthUser", () => {
  let database: Awaited<ReturnType<typeof createEmptyTestDatabase>>;
  let prisma: PrismaClient;

  beforeAll(async () => {
    database = await createEmptyTestDatabase("migracion_columnas_usuario");
    for (const name of migrations().filter((name) => name < target)) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
    prisma = testPrismaClient(database.url);

    await prisma.$executeRawUnsafe(`INSERT INTO "Client" ("id", "name", "email", "status", "updatedAt") VALUES
      ('m6-normal', 'Normal', 'normal@example.test', 'ACTIVE', NOW()),
      ('m6-sin', 'Sin membresía', 'sin@example.test', 'ACTIVE', NOW()),
      ('m6-retirada', 'Retirada', 'retirada@example.test', 'ACTIVE', NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "AuthUser" ("id", "username", "passwordHash", "role", "clientId", "accountId", "accountType", "updatedAt") VALUES
      ('m6-u-normal', 'normal@example.test', 'x', 'CLIENT', 'm6-normal', 'a', 'PREPAGO', NOW()),
      ('m6-u-sin', 'sin@example.test', 'x', 'CLIENT', 'm6-sin', 'b', 'POSTPAGO', NOW()),
      ('m6-u-retirada', 'retirada@example.test', 'x', 'CLIENT', 'm6-retirada', 'c', 'PREPAGO', NOW()),
      ('m6-u-huerfano', 'huerfano@example.test', 'x', 'CLIENT', 'm6-no-existe', NULL, NULL, NOW()),
      ('m6-u-admin', 'admin@example.test', 'x', 'ADMIN', NULL, NULL, NULL, NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "ClientMembership" ("id", "userId", "clientId", "status", "revokedAt") VALUES
      ('m6-mem-normal', 'm6-u-normal', 'm6-normal', 'ACTIVE', NULL),
      ('m6-mem-retirada', 'm6-u-retirada', 'm6-retirada', 'REVOKED', NOW())`);

    for (const name of migrations().filter((name) => name >= target)) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.drop();
  });

  const membershipsOf = (userId: string) => prisma.clientMembership.findMany({ where: { userId }, select: { clientId: true, status: true } });

  it("quien no tenía membresía la recibe antes de perder la columna", async () => {
    expect(await membershipsOf("m6-u-sin")).toEqual([{ clientId: "m6-sin", status: "ACTIVE" }]);
  });

  it("las membresías existentes quedan como estaban, sin duplicarse", async () => {
    expect(await membershipsOf("m6-u-normal")).toEqual([{ clientId: "m6-normal", status: "ACTIVE" }]);
  });

  it("una membresía retirada no vuelve a dar acceso", async () => {
    expect(await membershipsOf("m6-u-retirada")).toEqual([{ clientId: "m6-retirada", status: "REVOKED" }]);
  });

  it("no se crean membresías hacia clientes que no existen ni para el equipo", async () => {
    expect(await membershipsOf("m6-u-huerfano")).toEqual([]);
    expect(await membershipsOf("m6-u-admin")).toEqual([]);
  });

  it("las columnas y su índice desaparecen y los usuarios siguen ahí", async () => {
    const columns = await prisma.$queryRawUnsafe<{ column_name: string }[]>(`SELECT column_name FROM information_schema.columns WHERE table_name = 'AuthUser' AND column_name IN ('clientId', 'accountId', 'accountType')`);
    expect(columns).toEqual([]);
    const indexes = await prisma.$queryRawUnsafe<{ indexname: string }[]>(`SELECT indexname FROM pg_indexes WHERE tablename = 'AuthUser' AND indexname = 'AuthUser_clientId_idx'`);
    expect(indexes).toEqual([]);
    expect(await prisma.authUser.count({ where: { id: { startsWith: "m6-u-" } } })).toBe(5);
  });
});
