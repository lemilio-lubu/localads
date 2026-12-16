-- El código que el cliente ve y con el que se busca es el del pago (la
-- transferencia), no el de cada recarga: una transferencia puede cubrir varias.
-- Formato: «TX-» y un UUID, el mismo que tenían las recargas. Las
-- transferencias que ya existen reciben uno al azar; las recargas antiguas
-- conservan su «TX-<uuid>» y las nuevas nacen con «REC-».

ALTER TABLE "PaymentReceipt" ADD COLUMN "code" TEXT;

UPDATE "PaymentReceipt" SET "code" = 'TX-' || gen_random_uuid()::TEXT WHERE "code" IS NULL;

ALTER TABLE "PaymentReceipt" ALTER COLUMN "code" SET NOT NULL;

CREATE UNIQUE INDEX "PaymentReceipt_code_key" ON "PaymentReceipt"("code");
