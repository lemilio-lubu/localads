import { PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../src/database/prisma.service";
import { normalizeBillingProfile } from "../src/modules/billing/domain/billing-profile";
import { PrismaBillingBookRepository } from "../src/modules/billing/infrastructure/prisma-billing-book.repository";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { TransactionDetailStatus, TransactionRechargeStatus } from "../src/modules/recharges/domain/model/domain-status";
import { freezeBillingRecipient } from "../src/modules/recharges/infrastructure/persistence/billing-snapshot";
import { PrismaInvoiceAuthorizationRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-invoice-authorization.repository";
import { PrismaPhase7QueryRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-phase7-query.repository";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

const ana = normalizeBillingProfile({ ruc: "1791122334001", name: "Pérez Hermanos", email: "pagos@perez.ec" });
const john = normalizeBillingProfile({ ruc: "1792233445001", name: "Andes Trading S.A.", email: "facturas@andes.ec", phone: "0991234567" });
const north = { groupId: "book-group" } as const;

describe("libreta de facturación en la base de datos", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let books: PrismaBillingBookRepository;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("billing_book");
    prisma = testPrismaClient(testDatabase.url);
    books = new PrismaBillingBookRepository(prisma as PrismaService);
    await prisma.clientGroup.create({ data: { id: "book-group", name: "Bogati", legalName: "Bogati S.A." } });
    await prisma.client.createMany({ data: [
      { id: "book-north", name: "Bogati Norte", email: "norte@bogati.ec", ruc: "1790012345001", status: "ACTIVE", groupId: "book-group" },
      { id: "book-south", name: "Bogati Sur", email: "sur@bogati.ec", ruc: "1790012345001", status: "ACTIVE", groupId: "book-group" },
      { id: "book-solo", name: "Cliente Solo", email: "solo@example.test", ruc: "1790011223001", status: "ACTIVE" },
    ] });
    await prisma.account.create({ data: { id: "book-north-account", clientId: "book-north", status: "ACTIVE", type: AccountType.POSTPAID, creditDays: 30 } });
    await prisma.pauta.create({ data: { id: "book-meta", clientId: "book-north", platform: AdvertisingPlatform.META, status: "ACTIVE" } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  it("las sucursales de una empresa comparten libreta; un cliente sin empresa tiene la suya", async () => {
    const northHolder = await books.holderOf("book-north");
    expect(northHolder).toEqual({ owner: north, ownData: expect.objectContaining({ name: "Bogati S.A.", branch: "Bogati Norte", idNumber: "1790012345001" }) });
    expect((await books.holderOf("book-south"))?.owner).toEqual(north);
    expect((await books.holderOf("book-solo"))?.owner).toEqual({ clientId: "book-solo" });
    expect(await books.holderOf("nadie")).toBeNull();

    expect(await books.branchEmails(north, ["book-south", "book-north", "book-solo"])).toEqual([{ branch: "Bogati Norte", email: "norte@bogati.ec" }, { branch: "Bogati Sur", email: "sur@bogati.ec" }]);
    expect(await books.branchEmails(north, ["book-north"])).toEqual([{ branch: "Bogati Norte", email: "norte@bogati.ec" }]);
    expect(await books.branchEmails({ clientId: "book-solo" }, ["book-solo", "book-north"])).toEqual([{ branch: "Cliente Solo", email: "solo@example.test" }]);
    expect(await books.branchEmails({ clientId: "book-solo" }, ["book-north"])).toEqual([]);

    await books.create(north, "book-ana", ana, false, 20);
    expect((await books.list(north)).map((profile) => profile.id)).toEqual(["book-ana"]);
    expect(await books.list({ clientId: "book-solo" })).toEqual([]);
  });

  it("no repite unos mismos datos en la libreta, ni pasa del límite", async () => {
    await expect(books.create(north, "book-ana-2", ana, false, 20)).rejects.toMatchObject({ code: "BILLING_PROFILE_EXISTS", status: 409 });
    await expect(books.create(north, "book-john", john, false, 1)).rejects.toMatchObject({ code: "BILLING_PROFILE_LIMIT", status: 409 });
    expect(await books.create({ clientId: "book-solo" }, "book-solo-ana", ana, false, 20)).toMatchObject({ id: "book-solo-ana" });
  });

  it("solo hay un predeterminado por libreta, y elegirlo con datos ajenos no hace nada", async () => {
    await books.create(north, "book-john", john, true, 20);
    expect(await books.setDefault(north, "book-ana")).toBe(true);
    expect((await books.list(north)).filter((profile) => profile.isDefault).map((profile) => profile.id)).toEqual(["book-ana"]);
    expect(await books.setDefault(north, "book-solo-ana")).toBe(false);
    expect((await books.list(north)).find((profile) => profile.isDefault)?.id).toBe("book-ana");
    await expect(prisma.billingProfile.update({ where: { id: "book-john" }, data: { isDefault: true } })).rejects.toThrow();
  });

  it("editar solo toca datos de su libreta y sin duplicar otros", async () => {
    expect(await books.update(north, "book-john", { ...john, email: "contabilidad@andes.ec" })).toMatchObject({ email: "contabilidad@andes.ec" });
    expect(await books.update({ clientId: "book-solo" }, "book-john", john)).toBeNull();
    await expect(books.update(north, "book-john", ana)).rejects.toMatchObject({ code: "BILLING_PROFILE_EXISTS" });
  });

  it("con altas, predeterminados y archivados a la vez, se respetan el límite y el predeterminado único sin errores", async () => {
    const solo = { clientId: "book-solo" } as const;
    const ruc = (index: number) => ["1793344556001", "1794455667001", "1795566778001", "1796677889001"][index]!;
    const adds = await Promise.allSettled([0, 1, 2, 3].map((index) => books.create(solo, `race-${index}`, { ...ana, ruc: ruc(index) }, true, 3)));
    expect(adds.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(adds.filter((result) => result.status === "rejected").map((result) => (result as PromiseRejectedResult).reason.code)).toEqual(["BILLING_PROFILE_LIMIT", "BILLING_PROFILE_LIMIT"]);
    const active = await books.list(solo);
    expect(active).toHaveLength(3);
    expect(active.filter((profile) => profile.isDefault)).toHaveLength(1);

    const [first, second] = active.filter((profile) => profile.id.startsWith("race-"));
    const races = await Promise.allSettled([books.setDefault(solo, first!.id), books.setDefault(solo, second!.id), books.archive(solo, first!.id), books.setDefault(solo, "book-solo-ana")]);
    expect(races.every((result) => result.status === "fulfilled")).toBe(true);
    const after = await prisma.billingProfile.findMany({ where: { clientId: "book-solo", isDefault: true }, select: { archivedAt: true } });
    expect(after.length).toBeLessThanOrEqual(1);
    expect(after.every((profile) => profile.archivedAt === null)).toBe(true);
    await books.setDefault(solo, null);
  });

  it("si el cliente pasó a una empresa mientras tanto, no guarda nada en su libreta vieja", async () => {
    const stale = { clientId: "book-north" } as const;
    await expect(books.create(stale, "book-stale", john, false, 20)).rejects.toMatchObject({ code: "BILLING_BOOK_CHANGED", status: 409 });
    await expect(books.setDefault(stale, null)).rejects.toMatchObject({ code: "BILLING_BOOK_CHANGED" });
    expect(await prisma.billingProfile.count({ where: { clientId: "book-north" } })).toBe(0);
  });

  it("la recarga copia los datos elegidos, tus datos si los pide aunque haya otro predeterminado, o los predeterminados; los ajenos se rechazan", async () => {
    const freeze = (clientId: string, profileId: string | null) => prisma.$transaction((database) => freezeBillingRecipient(database, clientId, profileId));
    expect(await freeze("book-south", "book-john")).toEqual({
      billingName: "Andes Trading S.A.", billingIdType: "RUC", billingId: "1792233445001", billingEmail: "contabilidad@andes.ec", billingAddress: null, billingPhone: "0991234567", billingBranch: null, billingProfileId: "book-john",
    });
    expect(await freeze("book-north", null)).toMatchObject({ billingName: "Pérez Hermanos", billingId: "1791122334001", billingProfileId: "book-ana" });
    expect(await freeze("book-north", "own")).toMatchObject({ billingName: "Bogati S.A.", billingBranch: "Bogati Norte", billingProfileId: null });
    await expect(freeze("book-north", "book-solo-ana")).rejects.toMatchObject({ code: "BILLING_PROFILE_NOT_FOUND", status: 404 });
    expect(await freeze("book-solo", null)).toMatchObject({ billingName: "Cliente Solo", billingIdType: "RUC", billingId: "1790011223001", billingProfileId: null });
  });

  it("archivar quita los datos de la libreta y del predeterminado, y ya no se pueden elegir", async () => {
    expect(await books.archive(north, "book-ana")).toBe(true);
    expect(await books.archive(north, "book-ana")).toBe(false);
    expect((await books.list(north)).map((profile) => profile.id)).toEqual(["book-john"]);
    const freeze = (profileId: string | null) => prisma.$transaction((database) => freezeBillingRecipient(database, "book-north", profileId));
    expect(await freeze(null)).toMatchObject({ billingName: "Bogati S.A.", billingBranch: "Bogati Norte", billingProfileId: null });
    await expect(freeze("book-ana")).rejects.toMatchObject({ code: "BILLING_PROFILE_NOT_FOUND" });
    expect(await books.create(north, "book-ana-again", ana, false, 20)).toMatchObject({ id: "book-ana-again" });
  });

  it("al enviar la factura, los datos de otro quedan como se eligieron aunque cambie la libreta o la ficha", async () => {
    await prisma.rechargeTransaction.create({ data: {
      id: "book-tx", code: "REC-book-tx", idempotencyKey: "book-tx", clientId: "book-north", accountId: "book-north-account",
      accountTypeSnapshot: AccountType.POSTPAID, creditDaysSnapshot: 30, rechargeStatus: TransactionRechargeStatus.COMPLETED,
      pautaAmount: 25, isdAmount: 1.25, agencyFeeAmount: 2.5, vatBaseAmount: 28.75, vatAmount: 4.31, totalAmount: 33.06, completedAt: new Date(),
      ...(await prisma.$transaction((database) => freezeBillingRecipient(database, "book-north", "book-john"))),
      details: { create: { id: "book-detail", pautaId: "book-meta", platformSnapshot: AdvertisingPlatform.META, requestedAmount: 25, isdAmount: 1.25, agencyFeeAmount: 2.5, vatBaseAmount: 28.75, vatAmount: 4.31, totalAmount: 33.06, status: TransactionDetailStatus.COMPLETED } },
      invoice: { create: { id: "book-invoice", invoiceNumber: "FAC-REC-book-tx", status: "ISSUED", issuedAt: new Date(), pautaSubtotal: 25, isdAmount: 1.25, agencyFeeAmount: 2.5, vatBaseAmount: 28.75, vatAmount: 4.31, totalAmount: 33.06 } },
    } });
    await books.update(north, "book-john", { ...john, name: "Andes Cambiado" });
    await prisma.client.update({ where: { id: "book-north" }, data: { name: "Norte Cambiado" } });

    const claim = await new PrismaInvoiceAuthorizationRepository(prisma as PrismaService).claimForAuthorization("book-invoice", new Date(), new Date(Date.now() + 60_000));
    expect(claim.kind === "CLAIMED" && claim.request.customer).toEqual({
      name: "Andes Trading S.A.", ruc: "1792233445001", email: "contabilidad@andes.ec", address: null, phone: "0991234567",
    });
  });

  it("el detalle de la recarga dice a quién se facturó y si fueron otros datos, para el cliente y para el equipo", async () => {
    const queries = new PrismaPhase7QueryRepository(prisma as PrismaService);
    const other = await queries.findTransactionDetailByClient({ transactionId: "book-tx", clientIds: ["book-north"] });
    expect(other?.billedTo).toEqual({ name: "Andes Trading S.A.", idType: "RUC", idNumber: "1792233445001", email: "contabilidad@andes.ec", address: null, phone: "0991234567", branch: null, otherData: true });
    expect((await queries.findTransactionDetail("book-tx"))?.billedTo).toEqual(other?.billedTo);
    expect(await queries.findTransactionDetailByClient({ transactionId: "book-tx", clientIds: ["book-solo"] })).toBeNull();
    expect(await queries.findTransactionDetail("book-tx", "gestor-ajeno")).toBeNull();

    await prisma.rechargeTransaction.update({ where: { id: "book-tx" }, data: await prisma.$transaction((database) => freezeBillingRecipient(database, "book-north", "own")) });
    expect((await queries.findTransactionDetailByClient({ transactionId: "book-tx", clientIds: ["book-north"] }))?.billedTo).toMatchObject({ name: "Bogati S.A.", branch: "Norte Cambiado", otherData: false });

    await prisma.rechargeTransaction.update({ where: { id: "book-tx" }, data: { billingName: null, billingIdType: null, billingId: null, billingEmail: null, billingProfileId: null, billingBranch: null } });
    expect((await queries.findTransactionDetail("book-tx"))?.billedTo).toBeNull();
  });
});
