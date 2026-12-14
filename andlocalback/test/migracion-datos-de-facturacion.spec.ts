import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmptyTestDatabase, executeSqlFile } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

const migrationsDir = resolve(__dirname, "../prisma/migrations");
const target = "20261213000000_datos_de_facturacion_congelados";

describe("migración datos de facturación congelados", () => {
  let database: Awaited<ReturnType<typeof createEmptyTestDatabase>>;
  let prisma: PrismaClient;

  beforeAll(async () => {
    database = await createEmptyTestDatabase("migracion_datos_factura");
    const previous = readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name) && name < target).sort();
    for (const name of previous) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
    prisma = testPrismaClient(database.url);

    await prisma.$executeRawUnsafe(`INSERT INTO "ClientGroup" ("id", "name", "legalName", "updatedAt") VALUES ('mig-group', 'Grupo Relleno', 'Relleno S.A.', NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "Client" ("id", "name", "email", "ruc", "address", "status", "groupId", "updatedAt") VALUES ('mig-branch', 'Relleno Norte', 'norte@relleno.test', '1790099887001', 'Quito', 'ACTIVE', 'mig-group', NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "Client" ("id", "name", "email", "ruc", "phone", "status", "updatedAt") VALUES ('mig-solo', 'Cliente Solo', 'solo@relleno.test', '1790011223001', '0991234567', 'ACTIVE', NOW())`);
    for (const client of ["mig-branch", "mig-solo"]) {
      await prisma.$executeRawUnsafe(`INSERT INTO "Account" ("id", "clientId", "status", "type") VALUES ('${client}-account', '${client}', 'ACTIVE', 'PREPAGO')`);
      await prisma.$executeRawUnsafe(`INSERT INTO "RechargeTransaction" ("id", "code", "idempotencyKey", "clientId", "accountId", "accountTypeSnapshot", "totalAmount", "updatedAt") VALUES ('${client}-tx', 'REC-${client}', '${client}', '${client}', '${client}-account', 'PREPAGO', 100, NOW())`);
    }

    const pending = readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name) && name >= target).sort();
    for (const name of pending) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.drop();
  });

  it("una recarga de sucursal queda a nombre de la razón social de su empresa, con la sucursal aparte", async () => {
    expect(await prisma.rechargeTransaction.findUniqueOrThrow({ where: { id: "mig-branch-tx" } })).toMatchObject({
      billingName: "Relleno S.A.", billingIdType: "RUC", billingId: "1790099887001", billingEmail: "norte@relleno.test", billingAddress: "Quito", billingPhone: null, billingBranch: "Relleno Norte",
    });
  });

  it("una recarga de un cliente sin empresa queda a su nombre, sin sucursal", async () => {
    expect(await prisma.rechargeTransaction.findUniqueOrThrow({ where: { id: "mig-solo-tx" } })).toMatchObject({
      billingName: "Cliente Solo", billingIdType: "RUC", billingId: "1790011223001", billingEmail: "solo@relleno.test", billingAddress: null, billingPhone: "0991234567", billingBranch: null,
    });
  });

  it("solo admite RUC como tipo de identificación", async () => {
    await expect(prisma.rechargeTransaction.update({ where: { id: "mig-solo-tx" }, data: { billingIdType: "DNI" } })).rejects.toThrow();
  });
});
