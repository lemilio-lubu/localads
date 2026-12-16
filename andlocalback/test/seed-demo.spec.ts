import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import { demoClients, demoCompany, seedBackendData } from "../src/database/seed-data";
import { clientAccessesOf } from "../src/modules/auth/client-access";
import { PasswordService } from "../src/modules/auth/password.service";
import { validateRuc } from "../src/modules/clients/domain/ruc";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

describe("seed de las cuentas demo", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("seed_demo");
    prisma = testPrismaClient(testDatabase.url);
    await seedBackendData(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  const accessesOf = async (username: string) => {
    const user = await prisma.authUser.findUniqueOrThrow({ where: { username } });
    return clientAccessesOf(prisma as PrismaService, user.id);
  };

  it("las cinco cuentas demo entran con la clave 1234", async () => {
    const users = await prisma.authUser.findMany({ where: { username: { endsWith: "@andlocal.test" } }, orderBy: { username: "asc" } });
    expect(users.map((user) => [user.username, user.role])).toEqual([
      ["admin@andlocal.test", "ADMIN"],
      ["empresa@andlocal.test", "CLIENT"],
      ["gestor@andlocal.test", "GESTOR"],
      ["pospago@andlocal.test", "CLIENT"],
      ["prepago@andlocal.test", "CLIENT"],
    ]);
    const passwords = new PasswordService();
    for (const user of users) expect(await passwords.verify("1234", user.passwordHash)).toBe(true);
  });

  it("prepago y pospago son clientes sueltos de una sola sucursal", async () => {
    expect(await accessesOf("prepago@andlocal.test")).toEqual([{ clientId: "client-001", accountId: "account-prepaid-001", accountType: "PREPAGO", name: "Migo Prepago", company: null }]);
    expect(await accessesOf("pospago@andlocal.test")).toEqual([{ clientId: "client-002", accountId: "account-postpaid-001", accountType: "POSTPAGO", name: "Migo Pospago", company: null }]);
  });

  it("empresa entra a las dos sucursales de Grupo Demo, una prepago y otra pospago", async () => {
    expect(await accessesOf("empresa@andlocal.test")).toEqual([
      { clientId: "client-003", accountId: "account-prepaid-003", accountType: "PREPAGO", name: "Demo Norte", company: "Grupo Demo" },
      { clientId: "client-004", accountId: "account-postpaid-004", accountType: "POSTPAGO", name: "Demo Sur", company: "Grupo Demo" },
    ]);
    expect(await prisma.clientGroup.findUniqueOrThrow({ where: { id: demoCompany.id } })).toMatchObject({ name: "Grupo Demo", legalName: "Grupo Demo S.A." });
  });

  it("los RUC demo son válidos para el SRI y las sucursales comparten el de su empresa", async () => {
    for (const client of demoClients) expect(validateRuc(client.ruc)).toBe(client.ruc);
    const branches = await prisma.client.findMany({ where: { groupId: demoCompany.id }, select: { ruc: true } });
    expect(new Set(branches.map((branch) => branch.ruc))).toEqual(new Set(["1790012345001"]));
  });

  it("el gestor lleva a prepago y a la empresa entera; pospago queda sin asignar", async () => {
    const managed = await prisma.client.findMany({ where: { managerId: "auth-gestor" }, select: { id: true }, orderBy: { id: "asc" } });
    expect(managed.map((client) => client.id)).toEqual(["client-001", "client-003", "client-004"]);
    expect((await prisma.client.findUniqueOrThrow({ where: { id: "client-002" } })).managerId).toBeNull();
  });

  it("volver a correrlo no duplica nada y devuelve la demo a su estado", async () => {
    await prisma.client.update({ where: { id: "client-001" }, data: { groupId: demoCompany.id, name: "Cambiado" } });
    const counts = async () => Promise.all([prisma.authUser.count(), prisma.client.count(), prisma.account.count(), prisma.pauta.count(), prisma.clientMembership.count(), prisma.clientGroup.count()]);
    const before = await counts();
    await seedBackendData(prisma);
    expect(await counts()).toEqual(before);
    expect(await prisma.client.findUniqueOrThrow({ where: { id: "client-001" } })).toMatchObject({ groupId: null, name: "Migo Prepago" });
  });

  it("cada sucursal demo tiene su referencia de pago y no cambia al volver a correrlo", async () => {
    const references = async () => (await prisma.client.findMany({ where: { id: { in: demoClients.map((client) => client.clientId) } }, select: { paymentReference: true }, orderBy: { id: "asc" } })).map((client) => client.paymentReference);
    const before = await references();
    for (const reference of before) expect(reference).toMatch(/^AND-[0-9A-F]{8}$/);
    await seedBackendData(prisma);
    expect(await references()).toEqual(before);
  });

  it("si cambiaron el correo de acceso de la empresa, lo devuelve a empresa@andlocal.test", async () => {
    await prisma.authUser.update({ where: { id: "auth-empresa" }, data: { username: "otra@grupodemo.ec" } });
    await seedBackendData(prisma);
    expect((await prisma.authUser.findUniqueOrThrow({ where: { id: "auth-empresa" } })).username).toBe("empresa@andlocal.test");
    expect(await prisma.authUser.count({ where: { username: "otra@grupodemo.ec" } })).toBe(0);
  });

  it("si convirtieron prepago en empresa, lo devuelve a cliente suelto con su libreta y sin la empresa vacía", async () => {
    await prisma.clientGroup.create({ data: { id: "group-convertido", name: "Migo", legalName: "Migo S.A." } });
    await prisma.client.update({ where: { id: "client-001" }, data: { groupId: "group-convertido" } });
    const profile = await prisma.billingProfile.create({ data: { id: "perfil-convertido", groupId: "group-convertido", name: "Migo S.A.", ruc: "1790012345001", email: "conta@migo.ec" } });
    await seedBackendData(prisma);
    expect((await prisma.client.findUniqueOrThrow({ where: { id: "client-001" } })).groupId).toBeNull();
    expect(await prisma.billingProfile.findUniqueOrThrow({ where: { id: profile.id } })).toMatchObject({ clientId: "client-001", groupId: null });
    expect(await prisma.clientGroup.findUnique({ where: { id: "group-convertido" } })).toBeNull();
    expect(await prisma.clientGroup.count({ where: { id: demoCompany.id } })).toBe(1);
  });

  it("si a la empresa convertida le añadieron otra sucursal, prepago pierde ese acceso y la empresa sigue con la suya", async () => {
    await prisma.clientGroup.create({ data: { id: "group-con-sucursal", name: "Migo", legalName: "Migo S.A." } });
    await prisma.client.update({ where: { id: "client-001" }, data: { groupId: "group-con-sucursal" } });
    await prisma.client.create({ data: { id: "client-sucursal-nueva", name: "Migo Norte", email: "norte@migo.ec", status: "ACTIVE", groupId: "group-con-sucursal" } });
    await prisma.clientMembership.create({ data: { userId: "auth-prepago", clientId: "client-sucursal-nueva" } });
    await seedBackendData(prisma);
    expect(await accessesOf("prepago@andlocal.test")).toEqual([{ clientId: "client-001", accountId: "account-prepaid-001", accountType: "PREPAGO", name: "Migo Prepago", company: null }]);
    expect((await prisma.client.findUniqueOrThrow({ where: { id: "client-sucursal-nueva" } })).groupId).toBe("group-con-sucursal");
    expect((await prisma.client.findUniqueOrThrow({ where: { id: "client-001" } })).groupId).toBeNull();
  });

  it("una sucursal que añadieron a Grupo Demo desde la app sigue con su acceso para empresa", async () => {
    await prisma.client.create({ data: { id: "client-demo-centro", name: "Demo Centro", email: "empresa@andlocal.test", status: "ACTIVE", groupId: demoCompany.id } });
    await prisma.clientMembership.create({ data: { userId: "auth-empresa", clientId: "client-demo-centro" } });
    await seedBackendData(prisma);
    expect(await prisma.clientMembership.findUniqueOrThrow({ where: { userId_clientId: { userId: "auth-empresa", clientId: "client-demo-centro" } } })).toMatchObject({ status: "ACTIVE", revokedAt: null });
  });

  it("si un usuario demo tomó el correo de otro, cada uno recupera el suyo", async () => {
    await prisma.authUser.update({ where: { id: "auth-prepago" }, data: { username: "libre@andlocal.test" } });
    await prisma.authUser.update({ where: { id: "auth-admin" }, data: { username: "prepago@andlocal.test" } });
    await seedBackendData(prisma);
    const usernames = await prisma.authUser.findMany({ where: { id: { in: ["auth-prepago", "auth-admin"] } }, select: { id: true, username: true }, orderBy: { id: "asc" } });
    expect(usernames).toEqual([{ id: "auth-admin", username: "admin@andlocal.test" }, { id: "auth-prepago", username: "prepago@andlocal.test" }]);
  });

  it("si un usuario ajeno a la demo usa un correo demo, se cancela sin cambiar nada y dice qué hacer", async () => {
    await prisma.authUser.update({ where: { id: "auth-empresa" }, data: { username: "otra@grupodemo.ec" } });
    await prisma.authUser.create({ data: { id: "usuario-real", username: "empresa@andlocal.test", passwordHash: "x", role: "CLIENT", status: "ACTIVE" } });
    await prisma.client.update({ where: { id: "client-003" }, data: { name: "Cambiado" } });
    try {
      await expect(seedBackendData(prisma)).rejects.toThrow("el correo empresa@andlocal.test ya lo usa otro usuario (usuario-real). Cámbiale el correo a ese usuario y vuelve a correr el seed.");
      expect((await prisma.client.findUniqueOrThrow({ where: { id: "client-003" } })).name).toBe("Cambiado");
    } finally {
      await prisma.authUser.delete({ where: { id: "usuario-real" } });
      await seedBackendData(prisma);
    }
  });
});
