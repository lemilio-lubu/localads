CREATE TABLE "BillingProfile" (
  "id" TEXT NOT NULL,
  "clientId" TEXT,
  "groupId" TEXT,
  "ruc" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "address" TEXT,
  "phone" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BillingProfile_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BillingProfile_one_owner_check" CHECK (("clientId" IS NULL) <> ("groupId" IS NULL)),
  CONSTRAINT "BillingProfile_default_active_check" CHECK (NOT "isDefault" OR "archivedAt" IS NULL)
);

CREATE INDEX "BillingProfile_clientId_idx" ON "BillingProfile"("clientId");
CREATE INDEX "BillingProfile_groupId_idx" ON "BillingProfile"("groupId");
CREATE UNIQUE INDEX "BillingProfile_client_default_key" ON "BillingProfile"("clientId") WHERE "isDefault" AND "clientId" IS NOT NULL;
CREATE UNIQUE INDEX "BillingProfile_group_default_key" ON "BillingProfile"("groupId") WHERE "isDefault" AND "groupId" IS NOT NULL;
CREATE UNIQUE INDEX "BillingProfile_client_identity_key" ON "BillingProfile"("clientId", "ruc") WHERE "archivedAt" IS NULL AND "clientId" IS NOT NULL;
CREATE UNIQUE INDEX "BillingProfile_group_identity_key" ON "BillingProfile"("groupId", "ruc") WHERE "archivedAt" IS NULL AND "groupId" IS NOT NULL;

ALTER TABLE "BillingProfile" ADD CONSTRAINT "BillingProfile_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BillingProfile" ADD CONSTRAINT "BillingProfile_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ClientGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RechargeTransaction" ADD COLUMN "billingProfileId" TEXT;

ALTER TABLE "RechargeTransaction" ADD CONSTRAINT "RechargeTransaction_billingProfileId_fkey" FOREIGN KEY ("billingProfileId") REFERENCES "BillingProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
