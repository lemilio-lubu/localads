-- El tipo de cuenta copiado en el usuario no se actualizaba al cambiar la
-- cuenta de prepago a pospago (o al revés). Se iguala con el de su cuenta.
UPDATE "AuthUser" AS u
SET "accountType" = a."type"
FROM "Account" AS a
WHERE u."accountId" = a."id"
  AND u."role" = 'CLIENT'
  AND u."accountType" IS DISTINCT FROM a."type";
