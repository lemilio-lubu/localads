-- Multicuenta, fase 4: cada aviso de un cliente guarda de qué sucursal es.
-- Las dos columnas admiten nulo: los avisos que ya existen no cambian.

ALTER TABLE "Notification" ADD COLUMN "clientId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "branchName" TEXT;
