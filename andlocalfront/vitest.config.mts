import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

process.env.TZ = "America/Guayaquil";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["app/**/*.test.{ts,tsx}"],
    restoreMocks: true,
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
