-- Multicuenta, fase 2: una empresa agrupa varias sucursales (clientes) con un
-- mismo acceso. Las sucursales comparten el RUC de la empresa y pueden
-- compartir el correo de facturacion, asi que ambos dejan de ser unicos en la
-- base; que no los use otro dueno lo comprueba la aplicacion.

CREATE TABLE "ClientGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientGroup_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Client" ADD COLUMN "groupId" TEXT;

DROP INDEX "Client_email_key";
DROP INDEX "Client_ruc_key";

CREATE INDEX "Client_groupId_idx" ON "Client"("groupId");
CREATE INDEX "Client_email_idx" ON "Client"("email");
CREATE INDEX "Client_ruc_idx" ON "Client"("ruc");

ALTER TABLE "Client" ADD CONSTRAINT "Client_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ClientGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
