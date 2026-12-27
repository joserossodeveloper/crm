import { index, integer, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** Datos comunes a toda la plataforma. Los de cada empresa están en schema.ts. */
export const PLATFORM_SCHEMA = "plataforma";
const platform = pgSchema(PLATFORM_SCHEMA);

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();

/** Las empresas que usan el CRM. */
export const tenants = platform.table("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** El nombre corto que va en la dirección: crm.midominio.com/<slug> */
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  status: text("status", { enum: ["activa", "suspendida"] }).notNull().default("activa"),
  createdAt: createdAt(),
  suspendedAt: ts("suspended_at"),
});

/** Todas las direcciones que ha tenido cada empresa: las antiguas siguen llevando a la actual. */
export const tenantSlugs = platform.table(
  "tenant_slugs",
  {
    slug: text("slug").primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("tenant_slugs_tenant_idx").on(t.tenantId)],
);

/** Quienes administran la plataforma. No son usuarios de ninguna empresa. */
export const admins = platform.table("admins", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  lastLoginAt: ts("last_login_at"),
  createdAt: createdAt(),
});

export const adminSessions = platform.table("admin_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  adminId: uuid("admin_id")
    .notNull()
    .references(() => admins.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
});

export const loginAttempts = platform.table("login_attempts", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: ts("reset_at").notNull(),
});

export type Tenant = Pick<typeof tenants.$inferSelect, "id" | "slug" | "name" | "status">;
export type Admin = typeof admins.$inferSelect;
