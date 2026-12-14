import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../src/database/prisma-client";
import { PrismaService } from "../src/database/prisma.service";
import { TransactionDetailStatus, TransactionPaymentStatus, TransactionRechargeStatus } from "../src/modules/recharges/domain/model/domain-status";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { PrismaPhase7QueryRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-phase7-query.repository";
import { PrismaPaymentDocumentsRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-payment-documents.repository";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

const amounts = { pautaAmount: 25, isdAmount: 1.25, agencyFeeAmount: 2.5, vatBaseAmount: 28.75, vatAmount: 4.31 };

describe("documentos de un pago en la base de datos", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let documents: PrismaPaymentDocumentsRepository;

  async function recharge(id: string, clientId: string, total: number, createdAt: string, extra: Record<string, unknown> = {}) {
    await prisma.rechargeTransaction.create({ data: {
      id, code: `REC-${id}`, idempotencyKey: id, clientId, accountId: `${clientId}-account`,
      accountTypeSnapshot: AccountType.PREPAID, rechargeStatus: TransactionRechargeStatus.COMPLETED,
      ...amounts, totalAmount: total, createdAt: new Date(createdAt),
      details: { create: [
        { id: `${id}-meta`, pautaId: `${clientId}-meta`, platformSnapshot: AdvertisingPlatform.META, requestedAmount: 20, isdAmount: 1, agencyFeeAmount: 2, vatBaseAmount: 23, vatAmount: 3.45, totalAmount: 26.45, status: TransactionDetailStatus.COMPLETED, createdAt: new Date(createdAt) },
      ] },
      payment: { create: { id: `${id}-payment`, status: TransactionPaymentStatus.PAID, expectedAmount: total } },
      ...extra,
    } });
  }

  async function allocate(receiptId: string, transactionId: string, amount: number, createdAt: string) {
    await prisma.paymentReceiptAllocation.create({ data: { receiptId, paymentId: `${transactionId}-payment`, amount, createdAt: new Date(createdAt) } });
  }

  beforeAll(async () => {
    testDatabase = await createTestDatabase("payment_documents");
    prisma = testPrismaClient(testDatabase.url);
    documents = new PrismaPaymentDocumentsRepository(prisma as PrismaService);
    await prisma.authUser.createMany({ data: [
      { id: "docs-manager-north", username: "norte@and.test", passwordHash: "x", role: "GESTOR" },
      { id: "docs-manager-south", username: "sur@and.test", passwordHash: "x", role: "GESTOR" },
    ] });
    await prisma.clientGroup.create({ data: { id: "docs-group", name: "Bogati", legalName: "Bogati S.A." } });
    await prisma.client.createMany({ data: [
      { id: "docs-north", name: "Bogati Norte", email: "norte@bogati.ec", ruc: "1790012345001", status: "ACTIVE", groupId: "docs-group", managerId: "docs-manager-north" },
      { id: "docs-south", name: "Bogati Sur", email: "sur@bogati.ec", ruc: "1790012345001", status: "ACTIVE", groupId: "docs-group", managerId: "docs-manager-south" },
      { id: "docs-solo", name: "Cliente Solo", email: "solo@example.test", ruc: "1790011223001", status: "ACTIVE" },
    ] });
    for (const clientId of ["docs-north", "docs-south"]) {
      await prisma.account.create({ data: { id: `${clientId}-account`, clientId, status: "ACTIVE", type: AccountType.PREPAID } });
      await prisma.pauta.create({ data: { id: `${clientId}-meta`, clientId, platform: AdvertisingPlatform.META, status: "ACTIVE" } });
    }
    await prisma.paymentReceipt.createMany({ data: [
      { id: "docs-receipt", clientId: "docs-north", groupId: "docs-group", code: "TX-DOCS0001", originalName: "t.pdf", mimeType: "application/pdf", size: 1, url: "/r", checksum: "a", createdAt: new Date("2026-12-12T15:00:00Z") },
      { id: "docs-receipt-later", clientId: "docs-north", groupId: "docs-group", code: "TX-DOCS0002", originalName: "t.pdf", mimeType: "application/pdf", size: 1, url: "/r", checksum: "b", createdAt: new Date("2026-12-13T15:00:00Z") },
    ] });
    await recharge("docs-a", "docs-north", 661.25, "2026-12-11T15:00:00Z", {
      billingName: "Inversiones Duarte", billingIdType: "RUC", billingId: "1791122334001", billingEmail: "pagos@duarte.ec",
      invoice: { create: { id: "docs-invoice-a", invoiceNumber: "FAC-REC-docs-a", fiscalNumber: "001-001-000000431", documentUrl: "/files/invoices/docs-invoice-a/content", pautaSubtotal: 25, isdAmount: 1.25, agencyFeeAmount: 2.5, vatBaseAmount: 28.75, vatAmount: 4.31, totalAmount: 661.25 } },
    });
    await recharge("docs-b", "docs-south", 132.25, "2026-12-12T10:00:00Z");
    await recharge("docs-moved", "docs-north", 50, "2026-12-10T15:00:00Z");
    await recharge("docs-rejected", "docs-north", 40, "2026-12-10T16:00:00Z", { payment: { create: { id: "docs-rejected-payment", status: TransactionPaymentStatus.REJECTED, expectedAmount: 40 } } });
    await allocate("docs-receipt", "docs-a", 661.25, "2026-12-12T15:00:00Z");
    await allocate("docs-receipt", "docs-b", 132.25, "2026-12-12T15:00:00Z");
    await allocate("docs-receipt", "docs-moved", 50, "2026-12-12T15:00:00Z");
    await allocate("docs-receipt-later", "docs-moved", 50, "2026-12-13T15:00:00Z");
    await allocate("docs-receipt", "docs-rejected", 40, "2026-12-12T15:00:00Z");
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  it("el admin ve las recargas de todas las sucursales que paga la transferencia, con su factura o sin ella", async () => {
    const found = await documents.loadPaymentDocuments("docs-receipt", {});
    expect(found?.receipt).toMatchObject({ id: "docs-receipt", code: "TX-DOCS0001", amount: 793.5, partial: false, verificationStatus: null });
    expect(found?.holder).toEqual({ name: "Bogati S.A.", idNumber: "1790012345001" });
    expect(found?.lines).toEqual([
      {
        transactionId: "docs-a", transactionCode: "REC-docs-a", createdAt: new Date("2026-12-11T15:00:00Z"), platforms: [AdvertisingPlatform.META],
        branch: "Bogati Norte", billedTo: { name: "Inversiones Duarte", idNumber: "1791122334001" }, totalAmount: 661.25,
        invoice: { id: "docs-invoice-a", invoiceNumber: "FAC-REC-docs-a", fiscalNumber: "001-001-000000431", issued: true, manual: false },
      },
      expect.objectContaining({ transactionId: "docs-b", branch: "Bogati Sur", billedTo: { name: "Bogati S.A.", idNumber: "1790012345001" }, totalAmount: 132.25, invoice: null }),
    ]);
  });

  it("una recarga que luego se pagó con otra transferencia, o cuyo pago fue rechazado, ya no cuenta para esta", async () => {
    expect((await documents.loadPaymentDocuments("docs-receipt-later", {}))?.lines.map((line) => line.transactionId)).toEqual(["docs-moved"]);
  });

  it("el cliente solo ve sus sucursales y el importe de lo suyo; lo ajeno no existe", async () => {
    const south = await documents.loadPaymentDocuments("docs-receipt", { clientIds: ["docs-south"] });
    expect(south?.lines.map((line) => line.transactionId)).toEqual(["docs-b"]);
    expect(south?.receipt).toMatchObject({ amount: 132.25, partial: true });
    expect(await documents.loadPaymentDocuments("docs-receipt", { clientIds: ["docs-solo"] })).toBeNull();
    expect(await documents.loadPaymentDocuments("docs-receipt", { clientIds: [] })).toBeNull();
  });

  it("el gestor solo baja transferencias que sean enteras de su cartera, como en la revisión", async () => {
    expect(await documents.loadPaymentDocuments("docs-receipt", { managerId: "docs-manager-north" })).toBeNull();
    expect(await documents.loadPaymentDocuments("docs-receipt", { managerId: "otro-gestor" })).toBeNull();
    expect((await documents.loadPaymentDocuments("docs-receipt-later", { managerId: "docs-manager-north" }))?.lines.map((line) => line.transactionId)).toEqual(["docs-moved"]);
    await prisma.client.update({ where: { id: "docs-south" }, data: { managerId: "docs-manager-north" } });
    const whole = await documents.loadPaymentDocuments("docs-receipt", { managerId: "docs-manager-north" });
    expect(whole?.lines.map((line) => line.transactionId)).toEqual(["docs-a", "docs-b"]);
    expect(whole?.receipt.partial).toBe(false);
    await prisma.client.update({ where: { id: "docs-south" }, data: { managerId: "docs-manager-south" } });
  });

  it("el listado de pagos dice el número del SRI de cada factura y a nombre de quién va", async () => {
    const page = await new PrismaPhase7QueryRepository(prisma as PrismaService).listPaymentsByClient({ clientIds: ["docs-north", "docs-south"], page: 1, pageSize: 10 });
    const group = page.items.find((item) => item.key === "docs-receipt");
    expect(group?.recharges.map((item) => item.id)).toEqual(["docs-a", "docs-b"]);
    expect(group?.invoices).toEqual([{
      transactionId: "docs-a", invoiceNumber: "FAC-REC-docs-a", fiscalNumber: "001-001-000000431", documentUrl: "/files/invoices/docs-invoice-a/content",
      billedToName: "Inversiones Duarte", otherData: false,
    }]);
  });

  it("una transferencia que no existe no devuelve nada", async () => {
    expect(await documents.loadPaymentDocuments("nada", {})).toBeNull();
  });
});
