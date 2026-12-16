import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import { clientAccessesOf } from "../src/modules/auth/client-access";
import { PrismaClientAdminRepository } from "../src/modules/clients/infrastructure/prisma-client-admin.repository";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { validRuc } from "./ruc-fixture";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

describe("Multicuenta fase 6 - el acceso de un cliente sale de sus membresías", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let clients: PrismaClientAdminRepository;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("multicuenta_fase_6");
    prisma = testPrismaClient(testDatabase.url);
    clients = new PrismaClientAdminRepository(prisma as PrismaService);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  async function newClient(accountType = AccountType.PREPAID) {
    const username = `u-${randomUUID()}@example.test`;
    const postpaid = accountType === AccountType.POSTPAID;
    const client = await clients.create({ name: "Cliente", email: `${randomUUID()}@example.test`, ruc: validRuc(), accountType, platforms: [AdvertisingPlatform.META], creditDays: postpaid ? 15 : 0, ...(postpaid && { creditLimit: 500 }) }, { username, passwordHash: "scrypt$s$h" }, null);
    const user = await prisma.authUser.findUniqueOrThrow({ where: { username } });
    return { client, user, username };
  }

  async function shareWith(userId: string, clientId: string) {
    await prisma.clientMembership.create({ data: { userId, clientId } });
  }

  it("el alta deja a la persona entrando a su cliente por la membresía", async () => {
    const { client, user } = await newClient();
    expect(await clientAccessesOf(prisma as PrismaService, user.id)).toEqual([{ clientId: client.id, accountId: client.account.id, accountType: "PREPAGO", name: "Cliente", company: null }]);
  });

  it("al pasar de prepago a pospago, la persona entra como pospago sin tocar su usuario", async () => {
    const { client, user } = await newClient();
    await clients.update(client.id, { accountType: AccountType.POSTPAID, creditDays: 15, creditLimit: 500 });
    expect((await clientAccessesOf(prisma as PrismaService, user.id))[0]?.accountType).toBe("POSTPAGO");
  });

  it("el acceso del cliente es la persona con membresía activa, sin otros clientes", async () => {
    const { client, username } = await newClient();
    expect(await clients.loginsOf(client.id)).toEqual([{ username, sharedWithOtherClients: false }]);
  });

  it("quien también entra a otro cliente sale marcado como compartido", async () => {
    const own = await newClient();
    const other = await newClient();
    await shareWith(own.user.id, other.client.id);
    expect(await clients.loginsOf(other.client.id)).toEqual([
      { username: own.username, sharedWithOtherClients: true },
      { username: other.username, sharedWithOtherClients: false },
    ]);
  });

  it("una membresía retirada no cuenta como acceso ni como otro cliente", async () => {
    const own = await newClient();
    const other = await newClient();
    await prisma.clientMembership.create({ data: { userId: own.user.id, clientId: other.client.id, status: "REVOKED", revokedAt: new Date() } });
    expect(await clients.loginsOf(other.client.id)).toEqual([{ username: other.username, sharedWithOtherClients: false }]);
    expect(await clients.loginsOf(own.client.id)).toEqual([{ username: own.username, sharedWithOtherClients: false }]);
    await prisma.clientMembership.updateMany({ where: { userId: other.user.id }, data: { status: "REVOKED", revokedAt: new Date() } });
    expect(await clients.loginsOf(other.client.id)).toEqual([]);
  });

  it("al cambiar el correo se renombra exactamente el usuario indicado", async () => {
    const { client, user, username } = await newClient();
    const email = `${randomUUID()}@example.test`;
    await clients.update(client.id, { email }, username);
    expect((await prisma.authUser.findUniqueOrThrow({ where: { id: user.id } })).username).toBe(email);
  });

  it("sin usuario indicado, cambiar el correo no renombra a nadie", async () => {
    const { client, user, username } = await newClient();
    await clients.update(client.id, { email: `${randomUUID()}@example.test` });
    expect((await prisma.authUser.findUniqueOrThrow({ where: { id: user.id } })).username).toBe(username);
  });

  it("si el usuario a renombrar ya no tiene acceso a ese cliente, no cambia nada y avisa", async () => {
    const own = await newClient();
    const other = await newClient();
    await expect(clients.update(own.client.id, { email: `${randomUUID()}@example.test` }, other.username)).rejects.toMatchObject({ code: "CLIENT_LOGIN_NOT_FOUND", status: 409 });
    expect((await prisma.authUser.findUniqueOrThrow({ where: { id: other.user.id } })).username).toBe(other.username);
    expect((await prisma.client.findUniqueOrThrow({ where: { id: own.client.id } })).email).toBe(own.client.email);
  });

  it("con la membresía retirada no se puede restablecer la clave de esa persona", async () => {
    const { client, user, username } = await newClient();
    await prisma.clientMembership.updateMany({ where: { userId: user.id }, data: { status: "REVOKED", revokedAt: new Date() } });
    expect(await clients.resetPassword(client.id, username, "scrypt$n$h")).toBe(false);
    expect((await prisma.authUser.findUniqueOrThrow({ where: { id: user.id } })).passwordHash).toBe("scrypt$s$h");
  });

  it("restablecer la clave solo toca a una persona con acceso a ese cliente", async () => {
    const own = await newClient();
    const other = await newClient();
    expect(await clients.resetPassword(own.client.id, other.username, "scrypt$n$h")).toBe(false);
    expect((await prisma.authUser.findUniqueOrThrow({ where: { id: other.user.id } })).passwordHash).toBe("scrypt$s$h");

    expect(await clients.resetPassword(own.client.id, own.username, "scrypt$n$h")).toBe(true);
    const updated = await prisma.authUser.findUniqueOrThrow({ where: { id: own.user.id } });
    expect(updated).toMatchObject({ passwordHash: "scrypt$n$h", mustChangePassword: true, tokenVersion: 1 });
  });
});
