SET lock_timeout = '5s';

INSERT INTO "ClientMembership" ("id", "userId", "clientId", "createdAt")
SELECT 'mem-f6-' || u."id", u."id", u."clientId", u."createdAt"
FROM "AuthUser" AS u
JOIN "Client" AS c ON c."id" = u."clientId"
WHERE u."role" = 'CLIENT'
ON CONFLICT ("userId", "clientId") DO NOTHING;

DROP INDEX IF EXISTS "AuthUser_clientId_idx";

ALTER TABLE "AuthUser"
  DROP COLUMN "clientId",
  DROP COLUMN "accountId",
  DROP COLUMN "accountType";

RESET lock_timeout;
