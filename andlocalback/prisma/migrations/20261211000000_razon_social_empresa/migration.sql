-- Razón social de la empresa: el nombre legal del RUC que comparten sus
-- sucursales. Las facturas de una sucursal salen a este nombre (el SRI pide
-- la razón social del dueño del RUC, no el nombre del local). Las empresas
-- que ya existen toman su nombre visible; se corrige al editarlas.

ALTER TABLE "ClientGroup" ADD COLUMN "legalName" TEXT;

UPDATE "ClientGroup" SET "legalName" = "name" WHERE "legalName" IS NULL;

ALTER TABLE "ClientGroup" ALTER COLUMN "legalName" SET NOT NULL;
