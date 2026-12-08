-- Multicuenta, fase 5: una transferencia puede pagar recargas de varias
-- sucursales de una misma empresa. groupId la marca; las de una sola
-- sucursal (todas las que ya existen) lo dejan en nulo.

ALTER TABLE "PaymentReceipt" ADD COLUMN "groupId" TEXT;

CREATE INDEX "PaymentReceipt_groupId_idx" ON "PaymentReceipt"("groupId");

ALTER TABLE "PaymentReceipt" ADD CONSTRAINT "PaymentReceipt_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ClientGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
