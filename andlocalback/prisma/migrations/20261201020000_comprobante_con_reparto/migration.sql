-- Una transferencia (PaymentReceipt) pasa a cubrir uno o varios pagos a
-- través de asignaciones, en lugar de colgar de un único pago. Los datos
-- existentes se trasladan antes de borrar la columna vieja: cada comprobante
-- queda con una asignación a su pago por el monto esperado.

-- 1. Tabla de asignaciones.
CREATE TABLE "PaymentReceiptAllocation" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentReceiptAllocation_pkey" PRIMARY KEY ("id")
);

-- 2. Una asignación por comprobante existente. El id deriva del comprobante
--    (hoy hay exactamente un pago por comprobante), sin depender de extensiones.
INSERT INTO "PaymentReceiptAllocation" ("id", "receiptId", "paymentId", "amount", "createdAt")
SELECT 'alloc_' || r."id", r."id", r."paymentId", p."expectedAmount", r."createdAt"
FROM "PaymentReceipt" r
JOIN "Payment" p ON p."id" = r."paymentId";

-- 3. Dueño de cada comprobante: el cliente de la transacción de su pago.
ALTER TABLE "PaymentReceipt" ADD COLUMN "clientId" TEXT;

UPDATE "PaymentReceipt" r
SET "clientId" = t."clientId"
FROM "Payment" p
JOIN "RechargeTransaction" t ON t."id" = p."transactionId"
WHERE p."id" = r."paymentId";

ALTER TABLE "PaymentReceipt" ALTER COLUMN "clientId" SET NOT NULL;

-- 4. La evidencia confirmada pasa a ser por transferencia: se quita el pago.
--    Siguen únicos el comprobante, su checksum y el código bancario.
ALTER TABLE "ConfirmedPaymentEvidence" DROP CONSTRAINT "ConfirmedPaymentEvidence_paymentId_fkey";
DROP INDEX "ConfirmedPaymentEvidence_paymentId_key";
ALTER TABLE "ConfirmedPaymentEvidence" DROP COLUMN "paymentId";

-- 5. El comprobante deja de colgar de un único pago.
ALTER TABLE "PaymentReceipt" DROP CONSTRAINT "PaymentReceipt_paymentId_fkey";
DROP INDEX "PaymentReceipt_paymentId_createdAt_idx";
ALTER TABLE "PaymentReceipt" DROP COLUMN "paymentId";

-- 6. Índices y claves foráneas.
CREATE INDEX "PaymentReceiptAllocation_paymentId_createdAt_idx" ON "PaymentReceiptAllocation"("paymentId", "createdAt");
CREATE UNIQUE INDEX "PaymentReceiptAllocation_receiptId_paymentId_key" ON "PaymentReceiptAllocation"("receiptId", "paymentId");
CREATE INDEX "PaymentReceipt_clientId_createdAt_idx" ON "PaymentReceipt"("clientId", "createdAt");

ALTER TABLE "PaymentReceipt" ADD CONSTRAINT "PaymentReceipt_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentReceiptAllocation" ADD CONSTRAINT "PaymentReceiptAllocation_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "PaymentReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentReceiptAllocation" ADD CONSTRAINT "PaymentReceiptAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
