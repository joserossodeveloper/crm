import { defineConfig } from "drizzle-kit";

/** Tablas de cada empresa. Las comunes se configuran en drizzle.plataforma.config.ts. */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle/empresa",
});
