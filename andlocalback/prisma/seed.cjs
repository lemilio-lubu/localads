const { existsSync } = require("node:fs");
const { postgresAdapter } = require("../src/database/postgres-adapter");
const { PrismaClient } = require("../src/database/prisma-client");
const { seedBackendData } = require("../src/database/seed-data");

if (existsSync(".env")) process.loadEnvFile(".env");

function assertDemoSeedAllowed(env = process.env) {
  if (env.ALLOW_DEMO_SEED === "true") return;
  const deployed = env.NODE_ENV === "production" || Boolean(env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_ENVIRONMENT);
  let host = "";
  try { host = new URL(env.DATABASE_URL ?? "").hostname; } catch { host = ""; }
  const localDatabase = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host);
  if (deployed || !localDatabase) {
    throw new Error("Seed cancelado: crea cuentas demo con clave 1234 y solo corre contra una base local. Usa ALLOW_DEMO_SEED=true si de verdad es una demo.");
  }
}

try {
  assertDemoSeedAllowed();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const database = new PrismaClient({ adapter: postgresAdapter(process.env.DATABASE_URL) });
seedBackendData(database)
  .then(() => console.info("Seed completado: cuentas demo prepago, pospago, empresa (Grupo Demo con dos sucursales), gestor y admin, todas con la clave 1234."))
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => database.$disconnect());
