import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import path from "node:path";
import { platformDb, schemaOf } from "./index";
import { PLATFORM_SCHEMA, tenants } from "./platform";

const LOCK_ID = 727_274;
const folder = (name: string) => path.join(process.cwd(), "drizzle", name);

/** Crea o actualiza las tablas de un esquema. Todo o nada: si algo falla, no queda a medias. */
async function migrateSchema(schemaName: string, migrationsFolder: string) {
  const migrations = readMigrationFiles({ migrationsFolder });
  await platformDb.transaction(async (tx) => {
    const run = (text: string) => tx.execute(sql.raw(text));
    // El candado evita que dos instancias migren a la vez.
    await run(`select pg_advisory_xact_lock(${LOCK_ID})`);
    await run(`create schema if not exists "${schemaName}"`);
    await run(`set local search_path to "${schemaName}"`);
    await run(`create table if not exists "${schemaName}"._migrations (id bigint primary key, applied_at timestamptz not null default now())`);
    const { rows } = (await run(`select id from _migrations`)) as unknown as { rows: { id: string | number }[] };
    const done = new Set(rows.map((r) => Number(r.id)));
    for (const migration of migrations) {
      if (done.has(migration.folderMillis)) continue;
      for (const statement of migration.sql) {
        // drizzle-kit escribe "public"; aquí las tablas van en el esquema de cada empresa.
        const text = statement.replaceAll('"public".', "").replace(/^\s*CREATE SCHEMA (?!IF)/, "CREATE SCHEMA IF NOT EXISTS ");
        if (text.trim()) await run(text);
      }
      await run(`insert into _migrations (id) values (${migration.folderMillis})`);
    }
  });
}

export const migrateTenant = (tenantId: string) => migrateSchema(schemaOf(tenantId), folder("empresa"));
export const migratePlatform = () => migrateSchema(PLATFORM_SCHEMA, folder("plataforma"));

/** Al arrancar: la plataforma y después cada empresa. */
export async function migrateAll() {
  await migratePlatform();
  for (const tenant of await platformDb.select({ id: tenants.id, slug: tenants.slug }).from(tenants)) {
    await migrateTenant(tenant.id).catch((err: unknown) => {
      throw new Error(`No se pudo actualizar la empresa "${tenant.slug}".`, { cause: err });
    });
  }
}
