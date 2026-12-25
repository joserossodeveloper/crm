import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: { alias: { "@": at("./src"), "server-only": at("./tests/server-only.ts") } },
  test: {
    environment: "node",
    testTimeout: 20_000,
    hookTimeout: 40_000,
    env: { PGLITE_DIR: "memory://", APP_SECRET: "clave-solo-para-pruebas-automaticas" },
  },
});
