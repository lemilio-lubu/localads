import { Prisma, PrismaClient } from "./prisma-client";
import { scryptSync } from "node:crypto";
import { generatePaymentReference } from "../modules/clients/domain/payment-reference";

export const demoCompany = { id: "group-demo", name: "Grupo Demo", legalName: "Grupo Demo S.A." } as const;

export const demoClients = [
  { clientId: "client-001", accountId: "account-prepaid-001", type: "PREPAGO", name: "Migo Prepago", email: "prepago@andlocal.test", ruc: "1712345675001", creditDays: 0, creditLimit: 0, groupId: null, managerId: "auth-gestor" },
  { clientId: "client-002", accountId: "account-postpaid-001", type: "POSTPAGO", name: "Migo Pospago", email: "pospago@andlocal.test", ruc: "0912345675001", creditDays: 5, creditLimit: 10_000, groupId: null, managerId: null },
  { clientId: "client-003", accountId: "account-prepaid-003", type: "PREPAGO", name: "Demo Norte", email: "empresa@andlocal.test", ruc: "1790012345001", creditDays: 0, creditLimit: 0, groupId: demoCompany.id, managerId: "auth-gestor" },
  { clientId: "client-004", accountId: "account-postpaid-004", type: "POSTPAGO", name: "Demo Sur", email: "empresa@andlocal.test", ruc: "1790012345001", creditDays: 15, creditLimit: 10_000, groupId: demoCompany.id, managerId: "auth-gestor" },
] as const;

export const demoUsers = [
  { id: "auth-prepago", username: "prepago@andlocal.test", name: null, role: "CLIENT", clientIds: ["client-001"], salt: "andlocal-prepago" },
  { id: "auth-flex", username: "pospago@andlocal.test", name: null, role: "CLIENT", clientIds: ["client-002"], salt: "andlocal-flex" },
  { id: "auth-empresa", username: "empresa@andlocal.test", name: null, role: "CLIENT", clientIds: ["client-003", "client-004"], salt: "andlocal-empresa" },
  { id: "auth-admin", username: "admin@andlocal.test", name: "Administrador", role: "ADMIN", clientIds: [], salt: "andlocal-admin" },
  { id: "auth-gestor", username: "gestor@andlocal.test", name: "Gestor de prueba", role: "GESTOR", clientIds: [], salt: "andlocal-gestor" },
] as const;

type DemoClient = (typeof demoClients)[number];
type DemoUser = (typeof demoUsers)[number];

const demoCompaniesOf = (user: DemoUser) => [...new Set(demoClients.filter((client) => (user.clientIds as readonly string[]).includes(client.clientId)).flatMap((client) => (client.groupId ? [client.groupId] : [])))];

const demoPasswordHash = (salt: string) => {
  const bytes = Buffer.from(salt);
  return `scrypt$${bytes.toString("base64url")}$${scryptSync("1234", bytes, 64).toString("base64url")}`;
};

async function undoConversionOutsideDemo(database: Prisma.TransactionClient, client: DemoClient) {
  const current = await database.client.findUnique({ where: { id: client.clientId }, select: { groupId: true } });
  const formerGroupId = current?.groupId;
  if (!formerGroupId || formerGroupId === client.groupId) return;
  await database.paymentReceipt.updateMany({ where: { clientId: client.clientId, groupId: formerGroupId }, data: { groupId: null } });
  await database.client.update({ where: { id: client.clientId }, data: { groupId: null } });
  const remainingBranches = await database.client.count({ where: { groupId: formerGroupId } });
  if (remainingBranches > 0 || formerGroupId === demoCompany.id) return;
  await database.billingProfile.updateMany({ where: { groupId: formerGroupId }, data: { groupId: null, clientId: client.clientId } });
  await database.paymentReceipt.updateMany({ where: { groupId: formerGroupId }, data: { groupId: null } });
  await database.clientGroup.delete({ where: { id: formerGroupId } });
}

async function freeDemoUsername(database: Prisma.TransactionClient, user: DemoUser) {
  const holder = await database.authUser.findUnique({ where: { username: user.username }, select: { id: true } });
  if (!holder || holder.id === user.id) return;
  if (demoUsers.some((demo) => demo.id === holder.id)) {
    await database.authUser.update({ where: { id: holder.id }, data: { username: `${holder.id}@reasignando.andlocal.test` } });
    return;
  }
  throw new Error(`Seed cancelado: el correo ${user.username} ya lo usa otro usuario (${holder.id}). Cámbiale el correo a ese usuario y vuelve a correr el seed.`);
}

async function seedDemoClient(database: Prisma.TransactionClient, client: DemoClient) {
  await undoConversionOutsideDemo(database, client);
  const identity = { name: client.name, email: client.email, ruc: client.ruc, status: "ACTIVE", groupId: client.groupId };
  await database.client.upsert({ where: { id: client.clientId }, update: identity, create: { id: client.clientId, ...identity } });
  await database.client.updateMany({ where: { id: client.clientId, paymentReference: null }, data: { paymentReference: generatePaymentReference() } });
  const terms = { clientId: client.clientId, status: "ACTIVE", type: client.type, creditDays: client.creditDays, creditLimit: client.creditLimit };
  await database.account.upsert({ where: { id: client.accountId }, update: terms, create: { id: client.accountId, ...terms } });
  for (const platform of ["META", "GOOGLE"] as const) {
    await database.pauta.upsert({
      where: { clientId_platform: { clientId: client.clientId, platform } },
      update: {},
      create: { id: `${client.clientId}-pauta-${platform.toLowerCase()}`, clientId: client.clientId, platform, status: "ACTIVE", currentBalance: 0, activatedAt: new Date() },
    });
  }
}

export async function seedBackendData(database: PrismaClient) {
  await database.$transaction(async (transaction) => {
    await transaction.clientGroup.upsert({
      where: { id: demoCompany.id },
      update: { name: demoCompany.name, legalName: demoCompany.legalName },
      create: demoCompany,
    });
    for (const client of demoClients) await seedDemoClient(transaction, client);
    for (const user of demoUsers) {
      await freeDemoUsername(transaction, user);
      const profile = { username: user.username, name: user.name, role: user.role, status: "ACTIVE" };
      await transaction.authUser.upsert({
        where: { id: user.id },
        update: profile,
        create: { id: user.id, passwordHash: demoPasswordHash(user.salt), ...profile },
      });
      for (const clientId of user.clientIds) {
        await transaction.clientMembership.upsert({ where: { userId_clientId: { userId: user.id, clientId } }, update: { status: "ACTIVE", revokedAt: null }, create: { userId: user.id, clientId } });
      }
      await transaction.clientMembership.updateMany({ where: { userId: user.id, status: "ACTIVE", clientId: { notIn: [...user.clientIds] }, NOT: { client: { groupId: { in: demoCompaniesOf(user) } } } }, data: { status: "REVOKED", revokedAt: new Date() } });
    }
    for (const client of demoClients) {
      await transaction.client.update({ where: { id: client.clientId }, data: { managerId: client.managerId } });
    }
  }, { timeout: 30_000 });
}
