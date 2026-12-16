ALTER TABLE "RechargeTransaction"
  ADD COLUMN "billingName" TEXT,
  ADD COLUMN "billingIdType" TEXT,
  ADD COLUMN "billingId" TEXT,
  ADD COLUMN "billingEmail" TEXT,
  ADD COLUMN "billingAddress" TEXT,
  ADD COLUMN "billingPhone" TEXT,
  ADD COLUMN "billingBranch" TEXT,
  ADD CONSTRAINT "RechargeTransaction_billingIdType_check" CHECK ("billingIdType" IS NULL OR "billingIdType" = 'RUC');

UPDATE "RechargeTransaction" AS t
SET
  "billingName" = COALESCE(g."legalName", c."name"),
  "billingIdType" = 'RUC',
  "billingId" = c."ruc",
  "billingEmail" = c."email",
  "billingAddress" = c."address",
  "billingPhone" = c."phone",
  "billingBranch" = CASE WHEN g."legalName" IS NULL THEN NULL ELSE c."name" END
FROM "Client" AS c
LEFT JOIN "ClientGroup" AS g ON g."id" = c."groupId"
WHERE c."id" = t."clientId"
  AND t."billingName" IS NULL;
