import { Prisma, PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../src/database/prisma.service";
import { TransactionDetailStatus, TransactionPaymentStatus, TransactionRechargeStatus } from "../src/modules/recharges/domain/model/domain-status";
import { AccountType, AdvertisingPlatform, VerificationIssue, VerificationStatus } from "../src/modules/recharges/domain/recharge.types";
import { PrismaPhase7QueryRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-phase7-query.repository";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";
import { paymentCodes, testPaymentCode } from "./support/payment-codes";

describe("persistencia de consultas fase 7", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let repository: PrismaPhase7QueryRepository;
  const clientA = "phase7-client-a";
  const clientB = "phase7-client-b";
  const createdAt = new Date("2026-09-10T15:00:00.000Z");

  beforeAll(async () => {
    testDatabase = await createTestDatabase("phase7_prisma_queries");
    prisma = testPrismaClient(testDatabase.url);
    repository = new PrismaPhase7QueryRepository(prisma as PrismaService);

    await prisma.client.createMany({ data: [
      { id: clientA, name: "Cliente Uno", email: "phase7-a@example.test", status: "ACTIVE" },
      { id: clientB, name: "Cliente Dos", email: "phase7-b@example.test", status: "ACTIVE" },
    ] });
    await prisma.account.createMany({ data: [
      { id: "phase7-account-a", clientId: clientA, status: "ACTIVE", type: AccountType.PREPAID },
      { id: "phase7-account-b", clientId: clientB, status: "ACTIVE", type: AccountType.POSTPAID, creditDays: 15 },
    ] });
    await prisma.pauta.createMany({ data: [
      { id: "phase7-meta", clientId: clientA, platform: AdvertisingPlatform.META, status: "ACTIVE", currentBalance: new Prisma.Decimal("5000") },
      { id: "phase7-google-google", clientId: clientA, platform: AdvertisingPlatform.GOOGLE, status: "ACTIVE", currentBalance: new Prisma.Decimal("1000") },
      { id: "phase7-tiktok", clientId: clientB, platform: AdvertisingPlatform.TIKTOK, status: "ACTIVE", currentBalance: new Prisma.Decimal("100") },
    ] });

    await createTransaction("phase7-tx-a1", "F7-A1", clientA, "phase7-account-a", "phase7-meta", AdvertisingPlatform.META, "500", createdAt);
    await createTransaction("phase7-tx-a2", "F7-A2", clientA, "phase7-account-a", "phase7-meta", AdvertisingPlatform.META, "200", createdAt);
    await createTransaction("phase7-tx-b1", "F7-B1", clientB, "phase7-account-b", "phase7-tiktok", AdvertisingPlatform.TIKTOK, "300", new Date("2026-09-09T15:00:00.000Z"), AccountType.POSTPAID);

    await prisma.invoice.create({ data: {
      id: "phase7-invoice", transactionId: "phase7-tx-a1", invoiceNumber: "INV-F7-001", status: "ISSUED",
      issuedAt: createdAt, pautaSubtotal: 500, isdAmount: 25, agencyFeeAmount: 5,
      vatBaseAmount: 575, vatAmount: 86.25, totalAmount: 661.25, documentUrl: "/invoices/f7.pdf",
    } });
    await prisma.paymentReceipt.create({ data: {
      id: "phase7-receipt", code: "TX-PHASE7AB", clientId: clientA, allocations: { create: { paymentId: "phase7-payment-a1", amount: 661.25 } }, originalName: "pago.pdf", mimeType: "application/pdf",
      size: 1234, url: "/receipts/pago.pdf", checksum: "secret-checksum", status: "PROCESSED", createdAt,
    } });
    await prisma.ocrResult.create({ data: {
      id: "phase7-ocr", receiptId: "phase7-receipt", bank: "Banco Pichincha", detectedAmount: 661.25,
      detectedDate: createdAt, detectedTransactionCode: "BANK-F7", confidence: 0.94, rawText: "auditoria OCR", createdAt,
    } });
    await prisma.transactionVerification.create({ data: {
      id: "phase7-verification",
      receiptId: "phase7-receipt", ocrResultId: "phase7-ocr", status: VerificationStatus.UNDER_REVIEW,
      expectedAmount: 661.25, detectedAmount: 661.25, amountMatches: true,
      issues: JSON.stringify([VerificationIssue.LOW_CONFIDENCE]), requiresManualReview: true, createdAt,
    } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  it("lee saldos y ultima recarga desde Pauta sin una Wallet persistida", async () => {
    const pautas = await repository.listPautasByClient(clientA);
    expect(pautas.map(({ platform, currentBalance }) => ({ platform, currentBalance }))).toEqual([
      { platform: AdvertisingPlatform.GOOGLE, currentBalance: 1000 },
      { platform: AdvertisingPlatform.META, currentBalance: 5000 },
    ]);
    expect(pautas.find((pauta) => pauta.platform === AdvertisingPlatform.META)?.lastRechargeAt).toBe(createdAt.toISOString());
  });

  it("pagina deterministamente y nunca mezcla transacciones de otro cliente", async () => {
    const first = await repository.listTransactionsByClient({ clientIds: [clientA], page: 1, pageSize: 1 });
    const second = await repository.listTransactionsByClient({ clientIds: [clientA], page: 2, pageSize: 1 });
    expect(first).toMatchObject({ totalItems: 2, totalPages: 2 });
    expect(first.items[0].id).toBe("phase7-tx-a2");
    expect(second.items[0].id).toBe("phase7-tx-a1");
    expect([...first.items, ...second.items].every((item) => item.clientId === clientA)).toBe(true);
  });

  it("resuelve ownership en la consulta y el detalle cliente no expone OCR ni checksum", async () => {
    expect(await repository.findTransactionDetailByClient({ transactionId: "phase7-tx-b1", clientIds: [clientA] })).toBeNull();
    const detail = await repository.findTransactionDetailByClient({ transactionId: "phase7-tx-a1", clientIds: [clientA] });
    expect(detail?.invoice).toMatchObject({ invoiceNumber: "INV-F7-001", totalAmount: 661.25 });
    expect(detail?.payment?.receipts[0]).not.toHaveProperty("checksum");
    expect(detail?.verification).toEqual({
      status: VerificationStatus.UNDER_REVIEW,
      reviewReason: null,
      updatedAt: expect.any(String),
    });
    expect(detail).not.toHaveProperty("verifications");
    expect(JSON.stringify(detail)).not.toContain("auditoria OCR");
    expect(JSON.stringify(detail)).not.toContain("secret-checksum");
  });

  it("aplica filtros administrativos combinables", async () => {
    const result = await repository.listTransactions({
      page: 1, pageSize: 20, clientId: clientB, accountType: AccountType.POSTPAID,
      rechargeStatus: TransactionRechargeStatus.COMPLETED, paymentStatus: TransactionPaymentStatus.PAID,
      dateFrom: new Date("2026-09-09T00:00:00.000Z"), dateTo: new Date("2026-09-09T23:59:59.999Z"),
    });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ id: "phase7-tx-b1", clientName: "Cliente Dos" });
  });

  it("el listado del cliente filtra por texto y fecha sin salirse de su propio historial", async () => {
    const porCodigo = await repository.listTransactionsByClient({ clientIds: [clientA], page: 1, pageSize: 20, search: "F7-A2" });
    expect(porCodigo.items.map((item) => item.code)).toEqual(["F7-A2"]);

    const porFecha = await repository.listTransactionsByClient({
      clientIds: [clientA], page: 1, pageSize: 20,
      dateFrom: new Date("2026-09-10T00:00:00.000Z"), dateTo: new Date("2026-09-10T23:59:59.999Z"),
    });
    expect(porFecha.totalItems).toBe(2);

    // El código existe, pero es de otro cliente: no puede alcanzarlo.
    const ajena = await repository.listTransactionsByClient({ clientIds: [clientA], page: 1, pageSize: 20, search: "F7-B1" });
    expect(ajena.items).toHaveLength(0);
  });

  it("busca por código de transacción y por nombre de cliente", async () => {
    const byCode = await repository.listTransactions({ page: 1, pageSize: 20, search: "F7-A2" });
    expect(byCode.items.map((item) => item.code)).toEqual(["F7-A2"]);

    const byClient = await repository.listTransactions({ page: 1, pageSize: 20, search: "Cliente Dos" });
    expect(byClient.items.map((item) => item.id)).toEqual(["phase7-tx-b1"]);

    const noMatch = await repository.listTransactions({ page: 1, pageSize: 20, search: "no-existe" });
    expect(noMatch.items).toHaveLength(0);
    expect(noMatch.totals).toEqual({ pautaAmount: 0, totalAmount: 0, payments: 0, unpaid: 0 });
  });

  it("busca por el código del pago, que es el que el cliente le pasa al admin", async () => {
    // Sin distinguir mayúsculas.
    const admin = await repository.listTransactions({ page: 1, pageSize: 20, search: "tx-phase7ab" });
    expect(admin.items.map((item) => ({ code: item.code, paymentCode: item.paymentCode }))).toEqual([{ code: "F7-A1", paymentCode: "TX-PHASE7AB" }]);

    const own = await repository.listTransactionsByClient({ clientIds: [clientA], page: 1, pageSize: 20, search: "TX-PHASE7AB" });
    expect(own.items.map((item) => item.id)).toEqual(["phase7-tx-a1"]);
    // Una recarga todavía sin transferencia no tiene código de pago.
    const unpaid = (await repository.listTransactions({ page: 1, pageSize: 20, search: "F7-A2" })).items[0];
    expect(unpaid?.paymentCode).toBeNull();

    const verifications = await repository.listVerifications({ scope: "ALL", page: 1, pageSize: 10, search: "tx-phase7ab" });
    expect(verifications.items.map((item) => ({ id: item.id, code: item.code }))).toEqual([{ id: "phase7-verification", code: "TX-PHASE7AB" }]);
    const detail = await repository.findTransactionDetail("phase7-tx-a1");
    expect(detail?.verifications.map((verification) => verification.code)).toEqual(["TX-PHASE7AB"]);
    expect(detail?.payment?.receipts.map((receipt) => receipt.code)).toEqual(["TX-PHASE7AB"]);
  });

  it("el resumen cuenta pagos y recargas por pagar, y cada fila cuántas recargas cubre su pago", async () => {
    const before = await repository.listTransactions({ page: 1, pageSize: 20 });
    // a1 tiene transferencia; a2 y b1 todavía no.
    expect(before.totals).toMatchObject({ payments: 1, unpaid: 2 });
    expect(before.items.find((item) => item.id === "phase7-tx-a1")?.paymentRecharges).toBe(1);
    expect(before.items.find((item) => item.id === "phase7-tx-a2")?.paymentRecharges).toBeUndefined();

    // Una transferencia paga a2 y b1 (dos sucursales); otra, rechazada, no cuenta como pago.
    await prisma.paymentReceipt.create({ data: {
      id: "phase7-receipt-juntas", code: "TX-PHASE7JUNTAS", clientId: clientA, originalName: "juntas.pdf", mimeType: "application/pdf",
      size: 1, url: "/receipts/juntas.pdf", checksum: "juntas", status: "PROCESSED", createdAt,
      allocations: { create: [{ paymentId: "phase7-payment-a2", amount: 1 }, { paymentId: "phase7-payment-b1", amount: 1 }] },
    } });
    await prisma.paymentReceipt.create({ data: {
      id: "phase7-receipt-rechazada", code: "TX-PHASE7MALA", clientId: clientA, originalName: "mala.pdf", mimeType: "application/pdf",
      size: 1, url: "/receipts/mala.pdf", checksum: "mala", status: "REJECTED", createdAt: new Date(createdAt.getTime() - 1000),
      allocations: { create: { paymentId: "phase7-payment-a1", amount: 1 } },
    } });
    try {
      const after = await repository.listTransactions({ page: 1, pageSize: 20 });
      expect(after.totals).toMatchObject({ payments: 2, unpaid: 0 });
      const rows = after.items.filter((item) => item.paymentCode === "TX-PHASE7JUNTAS");
      expect(rows.map((item) => item.paymentRecharges)).toEqual([2, 2]);
      // Buscar ese código muestra justo esas recargas.
      const search = await repository.listTransactions({ page: 1, pageSize: 20, search: "TX-PHASE7JUNTAS" });
      expect(search.items).toHaveLength(2);
      // Con el filtro de cliente, los totales siguen al filtro.
      const onlyB = await repository.listTransactions({ page: 1, pageSize: 20, clientId: clientB });
      expect(onlyB.totals).toMatchObject({ payments: 1, unpaid: 0 });
    } finally {
      await prisma.paymentReceiptAllocation.deleteMany({ where: { receiptId: { in: ["phase7-receipt-juntas", "phase7-receipt-rechazada"] } } });
      await prisma.paymentReceipt.deleteMany({ where: { id: { in: ["phase7-receipt-juntas", "phase7-receipt-rechazada"] } } });
    }
  });

  it("busca sin distinguir mayúsculas ni tildes, en el término y en el dato", async () => {
    const codes = async (search: string) => (await repository.listTransactions({ page: 1, pageSize: 20, search })).items.map((item) => item.code);
    expect(await codes("f7-a2")).toEqual(["F7-A2"]);
    expect(await codes("CLIENTE DÓS")).toEqual(["F7-B1"]);
    expect(await codes("%")).toEqual([]);

    await prisma.client.update({ where: { id: clientB }, data: { name: "Clienté Dos" } });
    try {
      expect(await codes("cliente dos")).toEqual(["F7-B1"]);
      const own = await repository.listTransactionsByClient({ clientIds: [clientB], page: 1, pageSize: 20, search: "CLIENTE" });
      expect(own.items.map((item) => item.code)).toEqual(["F7-B1"]);
    } finally {
      await prisma.client.update({ where: { id: clientB }, data: { name: "Cliente Dos" } });
    }

    const verifications = async (search: string, bank?: string) => (await repository.listVerifications({ scope: "ALL", page: 1, pageSize: 10, search, bank })).items.map((item) => item.id);
    expect(await verifications("cliente uno")).toEqual(["phase7-verification"]);
    expect(await verifications("BANCO PÍCHINCHA")).toEqual(["phase7-verification"]);
    expect(await verifications("bank-f7")).toEqual(["phase7-verification"]);
    expect(await verifications("f7-a1", "pichincha")).toEqual(["phase7-verification"]);
  });

  it("los totales describen el filtro completo, no la página devuelta", async () => {
    // Cliente Uno tiene dos transacciones (500 y 200 de pauta); pidiendo una sola
    // por página, el resumen debe seguir sumando las dos.
    const firstPage = await repository.listTransactions({ page: 1, pageSize: 1, clientId: clientA });
    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.totalItems).toBe(2);
    expect(firstPage.totals).toEqual({ pautaAmount: 700, totalAmount: 925.75, payments: 1, unpaid: 1 });

    // Y al estrechar el filtro, los totales bajan con él.
    const narrowed = await repository.listTransactions({ page: 1, pageSize: 20, search: "F7-A2" });
    expect(narrowed.totals).toEqual({ pautaAmount: 200, totalAmount: 264.5, payments: 0, unpaid: 1 });
  });

  it("el detalle expone las tarifas guardadas en la propia transacción", async () => {
    const detail = await repository.findTransactionDetail("phase7-tx-a1");
    expect(detail).toMatchObject({ isdRate: 0.05, agencyFeeRate: 0.1, vatRate: 0.15 });
  });

  it("incluye OCR, evidencia y auditoria únicamente en el detalle admin", async () => {
    const detail = await repository.findTransactionDetail("phase7-tx-a1");
    expect(detail?.verifications[0]).toMatchObject({
      id: "phase7-verification", issues: [VerificationIssue.LOW_CONFIDENCE],
      receipt: { checksum: "secret-checksum" }, ocr: { bank: "Banco Pichincha", transactionCode: "BANK-F7" },
    });
  });

  it("lista pendientes OCR con filtros y paginación", async () => {
    const result = await repository.listVerifications({
      scope: "REVIEW",
      page: 1, pageSize: 10, clientId: clientA, bank: "Pichincha", search: "F7-A1",
      dateFrom: new Date("2026-09-10T00:00:00.000Z"), dateTo: new Date("2026-09-10T23:59:59.999Z"),
    });
    expect(result).toMatchObject({ totalItems: 1, totalPages: 1 });
    expect(result.items[0]).toMatchObject({
      id: "phase7-verification", payments: [expect.objectContaining({ transactionCode: "F7-A1" })], clientName: "Cliente Uno",
      bank: "Banco Pichincha", bankReference: "BANK-F7", requestedPautaAmount: 500,
      expectedTransferAmount: 661.25, detectedTransferAmount: 661.25, amountDifference: 0,
      receiptContentUrl: "/api/v1/files/receipts/phase7-receipt/content", receiptMimeType: "application/pdf",
    });
    const approved = await repository.listVerifications({ scope: "APPROVED", page: 1, pageSize: 10, clientId: clientA });
    expect(approved.totalItems).toBe(0);
  });

  async function createTransaction(
    id: string, code: string, clientId: string, accountId: string, pautaId: string,
    platform: AdvertisingPlatform, pautaAmount: string, date: Date, type = AccountType.PREPAID,
  ) {
    const pauta = new Prisma.Decimal(pautaAmount);
    const isd = pauta.mul("0.05");
    const commission = pauta.mul("0.10");
    const vatBase = pauta.add(isd).add(commission);
    const vat = vatBase.mul("0.15");
    const total = vatBase.add(vat);
    await prisma.rechargeTransaction.create({ data: {
      id, code, idempotencyKey: id, clientId, accountId, accountTypeSnapshot: type,
      rechargeStatus: TransactionRechargeStatus.COMPLETED, pautaAmount: pauta, isdAmount: isd,
      agencyFeeAmount: commission, vatBaseAmount: vatBase, vatAmount: vat, totalAmount: total,
      completedAt: date, createdAt: date,
      details: { create: {
        id: `${id}-detail`, pautaId, platformSnapshot: platform, requestedAmount: pauta,
        isdAmount: isd, agencyFeeAmount: commission, vatBaseAmount: vatBase, vatAmount: vat,
        totalAmount: total, effectiveRechargeAmount: pauta, status: TransactionDetailStatus.COMPLETED,
        effectiveRechargeDate: date, completedAt: date, createdAt: date,
      } },
      payment: { create: {
        id: `phase7-payment-${code.slice(3).toLowerCase()}`, status: TransactionPaymentStatus.PAID,
        expectedAmount: total, confirmedAmount: total, confirmedAt: date, createdAt: date,
      } },
    } });
  }
});
