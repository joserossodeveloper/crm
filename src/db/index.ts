import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
type Handle = { db: Db; migrate: () => Promise<void> };

const MIGRATIONS = { migrationsFolder: path.join(process.cwd(), "drizzle") };
const LOCK_ID = 727_274;

function connectPostgres(url: string): Handle {
  const pool = new Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
    idleTimeoutMillis: 30_000,
  });
  // Sin este manejador, un corte de red en una conexión inactiva tumbaría el proceso.
  pool.on("error", (err) => console.error("[bd] conexión inactiva perdida:", err.message));
  return {
    db: drizzlePg(pool, { schema }) as unknown as Db,
    async migrate() {
      // El candado evita que dos instancias migren a la vez.
      const client = await pool.connect();
      try {
        await client.query("select pg_advisory_lock($1)", [LOCK_ID]);
        await migratePg(drizzlePg(client), MIGRATIONS);
      } finally {
        await client.query("select pg_advisory_unlock($1)", [LOCK_ID]).catch(() => {});
        client.release();
      }
    },
  };
}

/** Postgres embebido: permite usar el CRM en local sin instalar una base de datos. */
function connectEmbedded(dir: string): Handle {
  if (!dir.startsWith("memory://")) mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const local = drizzlePglite(client, { schema });
  return {
    db: local as unknown as Db,
    migrate: () => migratePglite(local, MIGRATIONS),
  };
}

function connect(): Handle {
  const url = process.env.DATABASE_URL;
  if (url) return connectPostgres(url);
  const dir = process.env.PGLITE_DIR;
  if (process.env.NODE_ENV === "production" && !dir) {
    throw new Error("Falta DATABASE_URL: en producción el CRM necesita una base de datos PostgreSQL.");
  }
  return connectEmbedded(dir ?? path.join(process.cwd(), ".data", "pg"));
}

const store = globalThis as unknown as { __crmDb?: Handle };
const handle = () => (store.__crmDb ??= connect());

/** Se conecta en el primer uso, para que compilar no requiera base de datos. */
export const db: Db = new Proxy({} as Db, {
  get(_, prop) {
    const real = handle().db;
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});

export const migrateDb = () => handle().migrate();
export { schema };
