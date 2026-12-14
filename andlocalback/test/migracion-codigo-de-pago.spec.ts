import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmptyTestDatabase, executeSqlFile } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

/* La migración da un código de pago a cada transferencia que ya existe. Se
   prueba desde una base en el estado anterior, con transferencias y recargas
   como las de producción: todas reciben un código distinto y las recargas no
   cambian el suyo. */
const migrationsDir = resolve(__dirname, "../prisma/migrations");
const target = "20261210000000_codigo_de_pago";

describe("migración código de pago", () => {
  let database: Awaited<ReturnType<typeof createEmptyTestDatabase>>;
  let prisma: PrismaClient;

  beforeAll(async () => {
    database = await createEmptyTestDatabase("migracion_codigo_pago");
    const previous = readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name) && name < target).sort();
    for (const name of previous) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
    prisma = testPrismaClient(database.url);

    await prisma.$executeRawUnsafe(`INSERT INTO "Client" ("id", "name", "email", "status", "updatedAt") VALUES ('mig-client', 'Cliente', 'mig@example.test', 'ACTIVE', NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "Account" ("id", "clientId", "status", "type", "creditDays", "creditLimit") VALUES ('mig-account', 'mig-client', 'ACTIVE', 'POSTPAGO', 30, 5000)`);
    await prisma.$executeRawUnsafe(`INSERT INTO "RechargeTransaction" ("id", "code", "idempotencyKey", "clientId", "accountId", "accountTypeSnapshot", "totalAmount", "updatedAt") VALUES ('mig-tx', 'TX-601ef669-09c6-46f6-ac7b-fbe278e8014d', 'idem', 'mig-client', 'mig-account', 'POSTPAGO', 100, NOW())`);
    for (let index = 0; index < 50; index += 1) {
      await prisma.$executeRawUnsafe(`INSERT INTO "PaymentReceipt" ("id", "clientId", "originalName", "mimeType", "size", "url", "checksum", "status", "updatedAt") VALUES ('mig-receipt-${index}', 'mig-client', 'r.png', 'image/png', 10, '/r.png', 'hash-${index}', 'PROCESSED', NOW())`);
    }

    const pending = readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name) && name >= target).sort();
    for (const name of pending) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.drop();
  });

  it("cada transferencia existente recibe un código de pago distinto y válido", async () => {
    const codes = (await prisma.paymentReceipt.findMany({ select: { code: true } })).map((receipt) => receipt.code);
    expect(codes).toHaveLength(50);
    for (const code of codes) expect(code).toMatch(/^TX-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Set(codes).size).toBe(50);
  });

  it("las recargas conservan su código y el del pago no se puede repetir", async () => {
    expect(await prisma.rechargeTransaction.findUnique({ where: { id: "mig-tx" }, select: { code: true } }))
      .toEqual({ code: "TX-601ef669-09c6-46f6-ac7b-fbe278e8014d" });
    const taken = (await prisma.paymentReceipt.findFirst({ select: { code: true } }))!.code;
    await expect(prisma.paymentReceipt.update({ where: { id: "mig-receipt-0" }, data: { code: taken } }).then(() =>
      prisma.paymentReceipt.update({ where: { id: "mig-receipt-1" }, data: { code: taken } }))).rejects.toThrow();
  });
});
