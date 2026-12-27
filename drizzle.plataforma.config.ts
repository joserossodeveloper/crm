import { defineConfig } from "drizzle-kit";

/** Tablas comunes: empresas, direcciones y administradores de la plataforma. */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/platform.ts",
  schemaFilter: ["plataforma"],
  out: "./drizzle/plataforma",
});
