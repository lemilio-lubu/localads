import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/* Las fechas se leen en la zona de los clientes: que «vence hoy» no dependa de
   la máquina que corre las pruebas. */
process.env.TZ = "America/Guayaquil";

/* Pruebas unitarias y de componentes del frontend (guía de Next:
   node_modules/next/dist/docs/01-app/02-guides/testing/vitest.md).
   Las pantallas completas y los flujos se prueban con Playwright en e2e/. */
export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["app/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    /* Las clases de CSS Modules con su nombre tal cual: la prueba dice
       «tiene la clase success», como el CSS. */
    css: { modules: { classNameStrategy: "non-scoped" } },
    coverage: {
      provider: "v8",
      include: ["app/lib/**/*.ts", "app/components/**/*.tsx", "app/features/**/*.tsx"],
      exclude: ["**/*.test.*", "**/*.module.css"],
      reporter: ["text-summary", "text", "html"],
      reportsDirectory: "./coverage",
    },
  },
});
