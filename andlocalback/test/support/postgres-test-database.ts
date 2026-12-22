import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import { testPrismaClient } from "./prisma-client";

/* Base PostgreSQL temporal para los tests de persistencia. Cada archivo de
   test crea la suya con las migraciones reales y el seed, y la borra al
   terminar: los tests no comparten estado ni tocan la base de desarrollo.

   El servidor sale de TEST_DATABASE_URL o, si no está, de DATABASE_URL (el
   .env del backend). Solo se usa su servidor y credenciales: la base de esa
   URL no se lee ni se escribe. */
const backendRoot = resolve(__dirname, "../..");

function serverUrl() {
  const fromEnv = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (fromEnv) return fromEnv;
  const line = readFileSync(resolve(backendRoot, ".env"), "utf8").split("\n").find((entry) => entry.startsWith("DATABASE_URL="));
  if (!line) throw new Error("Los tests de persistencia necesitan TEST_DATABASE_URL o DATABASE_URL (PostgreSQL)");
  return line.slice("DATABASE_URL=".length).trim().replace(/^"|"$/g, "");
}

function withDatabase(url: string, database: string) {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/* Base vacía, sin migraciones ni seed: para probar una migración partiendo
   del estado anterior a ella. */
export async function createEmptyTestDatabase(prefix: string) {
  const base = serverUrl();
  if (!base.startsWith("postgres")) throw new Error(`Los tests de persistencia necesitan PostgreSQL; la URL configurada es ${base.split(":")[0]}`);
  const name = `andlocal_test_${prefix}_${process.pid}_${Date.now()}`.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  /* Las órdenes CREATE/DROP DATABASE se lanzan desde la base de
     mantenimiento: no se puede borrar la base a la que uno está conectado. */
  const admin = testPrismaClient(withDatabase(base, "postgres"));
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  return {
    url: withDatabase(base, name),
    async drop() {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.$disconnect();
    },
  };
}

/* Ejecuta un archivo SQL entero (varias sentencias) contra la base indicada. */
export function executeSqlFile(url: string, file: string) {
  prisma(["db", "execute", "--file", file], { ...process.env, DATABASE_URL: url });
}

/* El CLI de Prisma se ejecuta con el mismo node que corre los tests, sin
   npx: en Windows execFileSync no encuentra «npx» (es npx.cmd) y todos los
   tests de persistencia fallaban con spawnSync npx ENOENT. Como npx, se suma
   node_modules/.bin al PATH: el seed se lanza con «tsx». */
function prisma(args: string[], baseEnv: NodeJS.ProcessEnv) {
  const pathKey = Object.keys(baseEnv).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  const env = { ...baseEnv, [pathKey]: [resolve(backendRoot, "node_modules/.bin"), baseEnv[pathKey]].filter(Boolean).join(delimiter) };
  execFileSync(process.execPath, [resolve(backendRoot, "node_modules/prisma/build/index.js"), ...args], { cwd: backendRoot, env, stdio: "pipe" });
}

export async function createTestDatabase(prefix: string) {
  const database = await createEmptyTestDatabase(prefix);
  const env = { ...process.env, DATABASE_URL: database.url };
  prisma(["migrate", "deploy"], env);
  /* Con el seed, el punto de partida es el que tenían los tests cuando
     copiaban dev.db: usuarios demo (auth-admin, auth-gestor…), clientes y
     pautas. Los tests crean además sus propios datos con identificadores
     únicos. */
  prisma(["db", "seed"], env);
  return database;
}
