-- A qué clientes (sucursales) entra cada persona. Paso «expandir»: las
-- columnas clientId, accountId y accountType de AuthUser siguen ahí.
CREATE TABLE "ClientMembership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "grantedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ClientMembership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClientMembership_userId_clientId_key" ON "ClientMembership"("userId", "clientId");
CREATE INDEX "ClientMembership_clientId_status_idx" ON "ClientMembership"("clientId", "status");

ALTER TABLE "ClientMembership" ADD CONSTRAINT "ClientMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AuthUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientMembership" ADD CONSTRAINT "ClientMembership_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Cada usuario cliente actual entra a su cliente, igual que hoy. Se copia
-- tal cual: un cliente dado de baja conserva la fila y el acceso lo sigue
-- cortando el estado del cliente, como hasta ahora.
INSERT INTO "ClientMembership" ("id", "userId", "clientId", "createdAt")
SELECT 'mem-' || u."id", u."id", u."clientId", u."createdAt"
FROM "AuthUser" AS u
JOIN "Client" AS c ON c."id" = u."clientId"
WHERE u."role" = 'CLIENT'
ON CONFLICT ("userId", "clientId") DO NOTHING;
