import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

/* Desde Prisma 7 la CLI no lee .env sola. Lo que ya esté en el entorno manda. */
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.cjs" },
  /* Vacía en la compilación: `prisma generate` no necesita la base. */
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
