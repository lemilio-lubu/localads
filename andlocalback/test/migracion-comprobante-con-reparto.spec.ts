import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { Prisma, PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmptyTestDatabase, executeSqlFile } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

/* La migración traslada cada comprobante de «cuelga de un pago» a «se reparte
   entre pagos». Se prueba partiendo de una base en el estado anterior, con
   datos como los de producción, para comprobar que nada se pierde. */
const migrationsDir = resolve(__dirname, "../prisma/migrations");
const target = "20261201020000_comprobante_con_reparto";

describe("migración comprobante con reparto", () => {
  let database: Awaited<ReturnType<typeof createEmptyTestDatabase>>;
  let prisma: PrismaClient;

  beforeAll(async () => {
    database = await createEmptyTestDatabase("migracion_reparto");
    const previous = readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name) && name < target).sort();
    for (const name of previous) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
    prisma = testPrismaClient(database.url);

    await prisma.$executeRawUnsafe(`INSERT INTO "Client" ("id", "name", "email", "status", "updatedAt") VALUES ('mig-client', 'Cliente', 'mig@example.test', 'ACTIVE', NOW())`);
    await prisma.$executeRawUnsafe(`INSERT INTO "Account" ("id", "clientId", "status", "type", "creditDays", "creditLimit") VALUES ('mig-account', 'mig-client', 'ACTIVE', 'POSTPAGO', 30, 5000)`);
    for (const [suffix, amount] of [["a", "1190.25"], ["b", "1136.03"]] as const) {
      await prisma.$executeRawUnsafe(`INSERT INTO "RechargeTransaction" ("id", "code", "idempotencyKey", "clientId", "accountId", "accountTypeSnapshot", "totalAmount", "updatedAt") VALUES ('mig-tx-${suffix}', 'TX-mig-${suffix}', 'idem-${suffix}', 'mig-client', 'mig-account', 'POSTPAGO', ${amount}, NOW())`);
      await prisma.$executeRawUnsafe(`INSERT INTO "Payment" ("id", "transactionId", "status", "expectedAmount", "updatedAt") VALUES ('mig-payment-${suffix}', 'mig-tx-${suffix}', 'UNDER_REVIEW', ${amount}, NOW())`);
    }
    // Dos comprobantes del pago A (uno rechazado y otro aprobado) y uno del pago B.
    for (const [id, payment, checksum] of [["mig-receipt-a1", "a", "hash-a1"], ["mig-receipt-a2", "a", "hash-a2"], ["mig-receipt-b1", "b", "hash-b1"]] as const) {
      await prisma.$executeRawUnsafe(`INSERT INTO "PaymentReceipt" ("id", "paymentId", "originalName", "mimeType", "size", "url", "checksum", "status", "updatedAt") VALUES ('${id}', 'mig-payment-${payment}', 'r.png', 'image/png', 10, '/r.png', '${checksum}', 'PROCESSED', NOW())`);
      await prisma.$executeRawUnsafe(`INSERT INTO "TransactionVerification" ("id", "transactionId", "paymentId", "receiptId", "status", "expectedAmount", "updatedAt") VALUES ('ver-${id}', 'mig-tx-${payment}', 'mig-payment-${payment}', '${id}', 'EN_REVISION', 1, NOW())`);
    }
    await prisma.$executeRawUnsafe(`INSERT INTO "ConfirmedPaymentEvidence" ("id", "paymentId", "receiptId", "verificationId", "receiptChecksum", "bankReferenceNormalized", "confirmedAt") VALUES ('mig-evidence', 'mig-payment-a', 'mig-receipt-a2', 'ver-mig-receipt-a2', 'hash-a2', 'BANK123', NOW())`);

    /* La migración y las que la siguen: la siguiente quita de la verificación
       la transacción y el pago, que ya se leen de la asignación. */
    const pending = readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name) && name >= target).sort();
    for (const name of pending) executeSqlFile(database.url, resolve(migrationsDir, name, "migration.sql"));
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await database.drop();
  });

  it("cada comprobante queda con una asignación a su pago por el monto esperado", async () => {
    const allocations = await prisma.paymentReceiptAllocation.findMany({
      orderBy: { receiptId: "asc" },
      select: { receiptId: true, paymentId: true, amount: true },
    });

    expect(allocations).toEqual([
      { receiptId: "mig-receipt-a1", paymentId: "mig-payment-a", amount: new Prisma.Decimal("1190.25") },
      { receiptId: "mig-receipt-a2", paymentId: "mig-payment-a", amount: new Prisma.Decimal("1190.25") },
      { receiptId: "mig-receipt-b1", paymentId: "mig-payment-b", amount: new Prisma.Decimal("1136.03") },
    ]);
  });

  it("cada comprobante queda a nombre del cliente de su pago", async () => {
    const receipts = await prisma.paymentReceipt.findMany({ select: { clientId: true } });

    expect(receipts).toHaveLength(3);
    expect(new Set(receipts.map((receipt) => receipt.clientId))).toEqual(new Set(["mig-client"]));
  });

  it("la evidencia confirmada se conserva y sigue siendo única por comprobante y código bancario", async () => {
    expect(await prisma.confirmedPaymentEvidence.findUnique({ where: { receiptId: "mig-receipt-a2" }, select: { receiptChecksum: true, bankReferenceNormalized: true } }))
      .toEqual({ receiptChecksum: "hash-a2", bankReferenceNormalized: "BANK123" });
    await expect(prisma.confirmedPaymentEvidence.create({ data: {
      receiptId: "mig-receipt-b1", verificationId: "ver-mig-receipt-b1", receiptChecksum: "hash-a2", confirmedAt: new Date(),
    } })).rejects.toMatchObject({ code: "P2002" });
  });

  it("las verificaciones existentes no cambian", async () => {
    expect(await prisma.transactionVerification.count()).toBe(3);
    expect(await prisma.transactionVerification.findUnique({
      where: { id: "ver-mig-receipt-b1" },
      select: { receiptId: true, receipt: { select: { allocations: { select: { paymentId: true } } } } },
    })).toEqual({ receiptId: "mig-receipt-b1", receipt: { allocations: [{ paymentId: "mig-payment-b" }] } });
  });
});
