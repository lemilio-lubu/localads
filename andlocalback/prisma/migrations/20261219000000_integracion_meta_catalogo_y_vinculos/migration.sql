-- CreateTable
CREATE TABLE "MetaAdAccount" (
    "id" TEXT NOT NULL,
    "externalAccountId" TEXT NOT NULL,
    "name" TEXT,
    "currency" TEXT,
    "timezone" TEXT,
    "platformStatus" TEXT,
    "accessStatus" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "lastVerifiedAt" TIMESTAMP(3),
    "lastAccessError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaAdAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdAccountBinding" (
    "id" TEXT NOT NULL,
    "metaAdAccountId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "pautaId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ANALYTICS_ONLY',
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "billingCutoverAt" TIMESTAMP(3),
    "initialSpendBaseline" DECIMAL(65,30),
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "closedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdAccountBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdAccountBindingAudit" (
    "id" TEXT NOT NULL,
    "bindingId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdAccountBindingAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MetaAdAccount_externalAccountId_key" ON "MetaAdAccount"("externalAccountId");

-- CreateIndex
CREATE INDEX "MetaAdAccount_accessStatus_idx" ON "MetaAdAccount"("accessStatus");

-- CreateIndex
CREATE INDEX "AdAccountBinding_clientId_status_idx" ON "AdAccountBinding"("clientId", "status");

-- CreateIndex
CREATE INDEX "AdAccountBinding_pautaId_status_idx" ON "AdAccountBinding"("pautaId", "status");

-- CreateIndex
CREATE INDEX "AdAccountBinding_metaAdAccountId_status_idx" ON "AdAccountBinding"("metaAdAccountId", "status");

-- CreateIndex
CREATE INDEX "AdAccountBindingAudit_bindingId_createdAt_idx" ON "AdAccountBindingAudit"("bindingId", "createdAt");

-- AddForeignKey
ALTER TABLE "AdAccountBinding" ADD CONSTRAINT "AdAccountBinding_metaAdAccountId_fkey" FOREIGN KEY ("metaAdAccountId") REFERENCES "MetaAdAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdAccountBinding" ADD CONSTRAINT "AdAccountBinding_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdAccountBinding" ADD CONSTRAINT "AdAccountBinding_pautaId_fkey" FOREIGN KEY ("pautaId") REFERENCES "Pauta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdAccountBindingAudit" ADD CONSTRAINT "AdAccountBindingAudit_bindingId_fkey" FOREIGN KEY ("bindingId") REFERENCES "AdAccountBinding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Valores admitidos: el resto del código confía en ellos.
ALTER TABLE "MetaAdAccount" ADD CONSTRAINT "MetaAdAccount_accessStatus_check" CHECK ("accessStatus" IN ('ACCESSIBLE', 'NOT_ACCESSIBLE'));
ALTER TABLE "MetaAdAccount" ADD CONSTRAINT "MetaAdAccount_source_check" CHECK ("source" IN ('DISCOVERY', 'IMPORT'));
ALTER TABLE "MetaAdAccount" ADD CONSTRAINT "MetaAdAccount_externalAccountId_check" CHECK ("externalAccountId" ~ '^act_[0-9]{1,20}$');
ALTER TABLE "AdAccountBinding" ADD CONSTRAINT "AdAccountBinding_status_check" CHECK ("status" IN ('ANALYTICS_ONLY', 'BILLING_ACTIVE', 'CLOSED'));
ALTER TABLE "AdAccountBinding" ADD CONSTRAINT "AdAccountBinding_closed_check" CHECK (("status" = 'CLOSED') = ("effectiveTo" IS NOT NULL));

-- ARD-002 §8: una cuenta Meta tiene a lo sumo un vínculo abierto, y una pauta
-- también (MVP). Sumar el mismo consumo a dos billeteras sería un doble débito,
-- así que lo impide la base, no solo la aplicación.
CREATE UNIQUE INDEX "AdAccountBinding_one_open_per_account" ON "AdAccountBinding"("metaAdAccountId") WHERE "status" <> 'CLOSED';
CREATE UNIQUE INDEX "AdAccountBinding_one_open_per_pauta" ON "AdAccountBinding"("pautaId") WHERE "status" <> 'CLOSED';

-- La pauta del vínculo es del cliente del vínculo. La aplicación lo valida;
-- esto evita que un error futuro cruce el consumo de un cliente a otro.
CREATE FUNCTION "ad_account_binding_pauta_of_client"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Pauta" WHERE "id" = NEW."pautaId" AND "clientId" = NEW."clientId") THEN
    RAISE EXCEPTION 'La pauta % no es del cliente %', NEW."pautaId", NEW."clientId"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "AdAccountBinding_pauta_of_client"
  BEFORE INSERT OR UPDATE OF "pautaId", "clientId" ON "AdAccountBinding"
  FOR EACH ROW EXECUTE FUNCTION "ad_account_binding_pauta_of_client"();

-- Auditoría de vínculos: solo inserción, como SecurityAuditEvent.
CREATE FUNCTION "ad_account_binding_audit_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AdAccountBindingAudit es de solo inserción (% bloqueado)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "AdAccountBindingAudit_no_update_delete"
  BEFORE UPDATE OR DELETE ON "AdAccountBindingAudit"
  FOR EACH ROW EXECUTE FUNCTION "ad_account_binding_audit_append_only"();

CREATE TRIGGER "AdAccountBindingAudit_no_truncate"
  BEFORE TRUNCATE ON "AdAccountBindingAudit"
  FOR EACH STATEMENT EXECUTE FUNCTION "ad_account_binding_audit_append_only"();
