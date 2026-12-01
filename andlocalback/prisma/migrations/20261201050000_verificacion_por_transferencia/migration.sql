-- La verificación pertenece a la transferencia (su comprobante), no a un pago:
-- los pagos que cubre se leen de PaymentReceiptAllocation. Con un solo pago
-- por transferencia estas columnas repetían esa asignación; con el pago
-- agrupado ya no alcanzan, así que se quitan. No se pierde información.


-- DropForeignKey
ALTER TABLE "TransactionVerification" DROP CONSTRAINT "TransactionVerification_paymentId_fkey";

-- DropForeignKey
ALTER TABLE "TransactionVerification" DROP CONSTRAINT "TransactionVerification_transactionId_fkey";

-- DropIndex
DROP INDEX "TransactionVerification_paymentId_createdAt_idx";

-- DropIndex
DROP INDEX "TransactionVerification_transactionId_createdAt_idx";

-- AlterTable
ALTER TABLE "TransactionVerification" DROP COLUMN "paymentId",
DROP COLUMN "transactionId";

