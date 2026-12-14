import { Prisma, PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../src/database/prisma.service";
import { TransactionDetailStatus, TransactionPaymentStatus, TransactionRechargeStatus } from "../src/modules/recharges/domain/model/domain-status";
import { AccountType, AdvertisingPlatform } from "../src/modules/recharges/domain/recharge.types";
import { PrismaPhase7QueryRepository } from "../src/modules/recharges/infrastructure/persistence/prisma-phase7-query.repository";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

/* La lista del cliente por pagos, una sola y por fecha: lo que espera
   transferencia va suelto y lo demás, agrupado por la transferencia que lo cubre. */
describe("lista del cliente por pagos", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let repository: PrismaPhase7QueryRepository;
  const north = "pagos-norte";
  const south = "pagos-sur";
  const other = "pagos-ajeno";
  const day = (value: number) => new Date(`2026-12-${String(value).padStart(2, "0")}T15:00:00.000Z`);

  beforeAll(async () => {
    testDatabase = await createTestDatabase("lista_por_pagos");
    prisma = testPrismaClient(testDatabase.url);
    repository = new PrismaPhase7QueryRepository(prisma as PrismaService);

    await prisma.client.createMany({ data: [
      { id: north, name: "Sucursal Norte", email: "norte@example.test", status: "ACTIVE" },
      { id: south, name: "Sucursal Sur", email: "sur@example.test", status: "ACTIVE" },
      { id: other, name: "Otra Empresa", email: "otra@example.test", status: "ACTIVE" },
    ] });
    await prisma.account.createMany({ data: [north, south, other].map((clientId) => ({ id: `${clientId}-cuenta`, clientId, status: "ACTIVE", type: AccountType.POSTPAID, creditDays: 30 })) });
    await prisma.pauta.createMany({ data: [north, south, other].flatMap((clientId) => [AdvertisingPlatform.META, AdvertisingPlatform.GOOGLE, AdvertisingPlatform.TIKTOK]
      .map((platform) => ({ id: `${clientId}-${platform}`, clientId, platform, status: "ACTIVE" }))) });

    // Una transferencia que paga dos recargas de dos sucursales: una sola fila.
    await recharge("juntas-1", north, AdvertisingPlatform.META, day(5), TransactionPaymentStatus.UNDER_REVIEW);
    await recharge("juntas-2", south, AdvertisingPlatform.GOOGLE, day(6), TransactionPaymentStatus.UNDER_REVIEW);
    await receipt("rc-juntas", "TX-juntas", north, day(10), ["juntas-1", "juntas-2"]);

    // Pagada con una transferencia rechazada y luego otra: cuenta la última.
    await recharge("reintento", north, AdvertisingPlatform.META, day(2), TransactionPaymentStatus.PAID);
    await receipt("rc-rechazada", "TX-rechazada", north, day(3), ["reintento"]);
    await receipt("rc-buena", "TX-buena", north, day(4), ["reintento"]);

    // Por pagar: sin transferencia, y con la transferencia rechazada.
    await recharge("debe", south, AdvertisingPlatform.TIKTOK, day(8), TransactionPaymentStatus.IN_CREDIT);
    await recharge("rechazado", north, AdvertisingPlatform.GOOGLE, day(1), TransactionPaymentStatus.OVERDUE);
    await receipt("rc-vieja", "TX-vieja", north, day(2), ["rechazado"]);

    // Recarga rechazada sin transferencia: no se debe, va sola en «pagos».
    await recharge("anulada", north, AdvertisingPlatform.META, day(7), TransactionPaymentStatus.REJECTED, TransactionRechargeStatus.REJECTED);

    // Facturas: una ya con su documento y otra todavía sin él.
    await prisma.invoice.createMany({ data: [
      { transactionId: "juntas-1", invoiceNumber: "FAC-juntas-1", documentUrl: "/f/juntas-1.pdf", pautaSubtotal: 100, isdAmount: 5, agencyFeeAmount: 10, vatBaseAmount: 115, vatAmount: 17.25, totalAmount: 132.25 },
      { transactionId: "juntas-2", invoiceNumber: "FAC-juntas-2", documentUrl: null, pautaSubtotal: 100, isdAmount: 5, agencyFeeAmount: 10, vatBaseAmount: 115, vatAmount: 17.25, totalAmount: 132.25 },
    ] });

    // De otro cliente: nunca aparece.
    await recharge("ajena", other, AdvertisingPlatform.META, day(9), TransactionPaymentStatus.IN_CREDIT);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  const both = [north, south];

  const rows = (result: Awaited<ReturnType<PrismaPhase7QueryRepository["listPaymentsByClient"]>>) =>
    result.items.map((group) => ({ code: group.paymentCode, recharges: group.recharges.map((item) => item.id) }));

  it("una sola lista por fecha: lo que se debe suelto y lo demás agrupado por transferencia", async () => {
    const result = await repository.listPaymentsByClient({ clientIds: both, page: 1, pageSize: 20 });

    expect(result.totalItems).toBe(5);
    expect(rows(result)).toEqual([
      { code: "TX-juntas", recharges: ["juntas-1", "juntas-2"] },
      { code: null, recharges: ["debe"] },
      { code: null, recharges: ["anulada"] },
      { code: "TX-buena", recharges: ["reintento"] },
      // Su transferencia se rechazó: vuelve a esperar una y va suelta, con su fecha.
      { code: null, recharges: ["rechazado"] },
    ]);
    const together = result.items[0]!;
    expect(together.date).toBe(day(10).toISOString());
    expect(together.paymentStatus).toBe(TransactionPaymentStatus.UNDER_REVIEW);
    expect(together.totalAmount).toBe(264.5);
    expect(result.items[4]!.date).toBe(day(1).toISOString());
    // La recarga conserva el código de su última transferencia, aunque se rechazara.
    expect(result.items[4]!.recharges[0]!.paymentCode).toBe("TX-vieja");
  });

  it("pagina por filas: una transferencia nunca queda partida", async () => {
    const first = await repository.listPaymentsByClient({ clientIds: both, page: 1, pageSize: 1 });
    expect(first.items.map((group) => group.recharges.length)).toEqual([2]);
    expect(first.totalPages).toBe(5);
    const fourth = await repository.listPaymentsByClient({ clientIds: both, page: 4, pageSize: 1 });
    expect(fourth.items.map((group) => group.paymentCode)).toEqual(["TX-buena"]);
  });

  it("busca por el código del pago, también por uno rechazado, y por sucursal", async () => {
    const byCode = await repository.listPaymentsByClient({ clientIds: both, page: 1, pageSize: 20, search: "tx-JUNTAS" });
    expect(rows(byCode)).toEqual([{ code: "TX-juntas", recharges: ["juntas-1", "juntas-2"] }]);

    const byOldCode = await repository.listPaymentsByClient({ clientIds: both, page: 1, pageSize: 20, search: "TX-rechazada" });
    expect(byOldCode.items.map((group) => group.paymentCode)).toEqual(["TX-buena"]);

    const byBranch = await repository.listPaymentsByClient({ clientIds: both, page: 1, pageSize: 20, search: "sur" });
    expect(rows(byBranch)).toEqual([{ code: "TX-juntas", recharges: ["juntas-2"] }, { code: null, recharges: ["debe"] }]);
  });

  it("filtra por plataforma y por la fecha que se ve en cada fila", async () => {
    const tiktok = await repository.listPaymentsByClient({ clientIds: both, page: 1, pageSize: 20, platform: AdvertisingPlatform.TIKTOK });
    expect(rows(tiktok)).toEqual([{ code: null, recharges: ["debe"] }]);

    // La transferencia es del día 10, aunque sus recargas son del 5 y el 6.
    const tenth = await repository.listPaymentsByClient({ clientIds: both, page: 1, pageSize: 20, dateFrom: day(9), dateTo: day(11) });
    expect(tenth.items.map((group) => group.paymentCode)).toEqual(["TX-juntas"]);
  });

  it("el pago lleva su transferencia y solo las facturas que ya se pueden abrir", async () => {
    const result = await repository.listPaymentsByClient({ clientIds: both, page: 1, pageSize: 20 });
    expect(result.items[0]!.receipt).toEqual({ id: "rc-juntas", originalName: "pago.pdf" });
    expect(result.items[0]!.invoices).toEqual([{ transactionId: "juntas-1", invoiceNumber: "FAC-juntas-1", documentUrl: "/f/juntas-1.pdf" }]);
    // Una recarga suelta no tiene transferencia propia en la fila.
    expect(result.items[1]!.receipt).toBeNull();
  });

  it("una sucursal solo ve su parte de la transferencia compartida", async () => {
    const result = await repository.listPaymentsByClient({ clientIds: [south], page: 1, pageSize: 20 });
    expect(rows(result)).toEqual([{ code: "TX-juntas", recharges: ["juntas-2"] }, { code: null, recharges: ["debe"] }]);
    // Y tampoco las facturas de las recargas de la otra sucursal.
    expect(result.items[0]!.invoices).toEqual([]);
  });

  async function recharge(
    id: string, clientId: string, platform: AdvertisingPlatform, date: Date,
    paymentStatus: TransactionPaymentStatus, rechargeStatus = TransactionRechargeStatus.COMPLETED,
  ) {
    const pauta = new Prisma.Decimal("100");
    const total = new Prisma.Decimal("132.25");
    await prisma.rechargeTransaction.create({ data: {
      id, code: `REC-${id}`, idempotencyKey: id, clientId, accountId: `${clientId}-cuenta`, accountTypeSnapshot: AccountType.POSTPAID,
      rechargeStatus, pautaAmount: pauta, isdAmount: 5, agencyFeeAmount: 10, vatBaseAmount: 115, vatAmount: 17.25, totalAmount: total, createdAt: date,
      details: { create: {
        id: `${id}-detalle`, pautaId: `${clientId}-${platform}`, platformSnapshot: platform, requestedAmount: pauta,
        isdAmount: 5, agencyFeeAmount: 10, vatBaseAmount: 115, vatAmount: 17.25, totalAmount: total, status: TransactionDetailStatus.COMPLETED, createdAt: date,
      } },
      payment: { create: { id: `${id}-pago`, status: paymentStatus, expectedAmount: total, createdAt: date } },
    } });
  }

  async function receipt(id: string, code: string, clientId: string, date: Date, transactionIds: string[]) {
    await prisma.paymentReceipt.create({ data: {
      id, code, clientId, originalName: "pago.pdf", mimeType: "application/pdf", size: 10, url: `/r/${id}.pdf`, checksum: id, status: "PROCESSED", createdAt: date,
      allocations: { create: transactionIds.map((transactionId) => ({ paymentId: `${transactionId}-pago`, amount: 132.25, createdAt: date })) },
    } });
  }
});
