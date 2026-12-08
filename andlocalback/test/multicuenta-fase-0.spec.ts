import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import { PrismaClientAdminRepository } from "../src/modules/clients/infrastructure/prisma-client-admin.repository";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { validRuc } from "./ruc-fixture";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

/* Multicuenta, fase 0: dos correcciones previas a que una persona entre a
   varias sucursales, donde «qué cuenta es la tuya» pasa a importar más. */

/* La comprobación de «la cuenta es tuya» de esta fase la sustituye
   ClientAccessPolicy (fase 3): sus pruebas están en multicuenta-fase-3. */

describe("Multicuenta fase 0 - el tipo de cuenta del usuario sigue al de su cuenta", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let clients: PrismaClientAdminRepository;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("multicuenta_fase_0");
    prisma = testPrismaClient(testDatabase.url);
    clients = new PrismaClientAdminRepository(prisma as PrismaService);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  it("al pasar de prepago a pospago, el usuario pasa a pospago en la misma operación", async () => {
    const username = `u-${randomUUID()}`;
    const created = await clients.create({ name: "Cliente", email: `${randomUUID()}@example.test`, ruc: validRuc(), accountType: AccountType.PREPAID, platforms: [AdvertisingPlatform.META], creditDays: 0 }, { username, passwordHash: "scrypt$s$h" }, null);

    await clients.update(created.id, { accountType: AccountType.POSTPAID, creditDays: 15, creditLimit: 500 });

    const user = await prisma.authUser.findUniqueOrThrow({ where: { username } });
    expect(user.accountType).toBe("POSTPAGO");
  });

  it("cambiar otros datos no toca el tipo del usuario", async () => {
    const username = `u-${randomUUID()}`;
    const created = await clients.create({ name: "Cliente", email: `${randomUUID()}@example.test`, ruc: validRuc(), accountType: AccountType.PREPAID, platforms: [AdvertisingPlatform.META], creditDays: 0 }, { username, passwordHash: "scrypt$s$h" }, null);

    await clients.update(created.id, { name: "Cliente renombrado" });

    expect((await prisma.authUser.findUniqueOrThrow({ where: { username } })).accountType).toBe("PREPAGO");
  });
});
