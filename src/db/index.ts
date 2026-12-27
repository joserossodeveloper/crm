import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import type { Tenant } from "./platform";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/**
 * Cada empresa vive en su propio esquema. Una conexión solo ve el esquema de la empresa para la
 * que se pidió, de modo que ninguna consulta puede alcanzar por descuido los datos de otra.
 */
type Backend = { base: Db; open: (schemaName: string) => Db };

export function schemaOf(tenantId: string): string {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(tenantId)) throw new Error("Identificador de empresa no válido.");
  return `emp_${tenantId.replaceAll("-", "")}`;
}

function connectPostgres(url: string): Backend {
  const pool = new Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
    idleTimeoutMillis: 30_000,
  });
  // Sin este manejador, un corte de red en una conexión inactiva tumbaría el proceso.
  pool.on("error", (err) => console.error("[bd] conexión inactiva perdida:", err.message));

  // Todas las empresas comparten las mismas conexiones; al tomar una se fija su esquema.
  const current = new WeakMap<PoolClient, string>();
  const connect = async (schemaName: string) => {
    const client = await pool.connect();
    if (current.get(client) === schemaName) return client;
    try {
      await client.query(`set search_path to "${schemaName}"`);
      current.set(client, schemaName);
      return client;
    } catch (err) {
      client.release(true);
      throw err;
    }
  };
  return {
    base: drizzlePg(pool) as unknown as Db,
    open(schemaName) {
      const scoped = new Pool(); // Nunca abre conexiones propias: delega en la compartida.
      scoped.connect = (() => connect(schemaName)) as Pool["connect"];
      scoped.query = (async (...args: Parameters<PoolClient["query"]>) => {
        const client = await connect(schemaName);
        try {
          return await client.query(...args);
        } finally {
          client.release();
        }
      }) as unknown as Pool["query"];
      return drizzlePg(scoped, { schema }) as unknown as Db;
    },
  };
}

/** Postgres embebido: permite usar el CRM en local sin instalar una base de datos. */
function connectEmbedded(dir: string): Backend {
  if (!dir.startsWith("memory://")) mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  // Hay una única conexión: se atiende una operación a la vez y antes se fija el esquema.
  let current = "";
  let queue: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(schemaName: string, fn: () => Promise<T>): Promise<T> => {
    const turn = queue.then(async () => {
      if (current !== schemaName) {
        await client.exec(`set search_path to "${schemaName}"`);
        current = schemaName;
      }
      return fn();
    });
    queue = turn.catch(() => {});
    return turn;
  };
  return {
    base: drizzlePglite(client) as unknown as Db,
    open(schemaName) {
      const scoped = {
        query: (...args: Parameters<PGlite["query"]>) => exclusive(schemaName, () => client.query(...args)),
        transaction: (fn: Parameters<PGlite["transaction"]>[0]) => exclusive(schemaName, () => client.transaction(fn)),
      } as unknown as PGlite;
      return drizzlePglite({ client: scoped, schema }) as unknown as Db;
    },
  };
}

function connect(): Backend {
  const url = process.env.DATABASE_URL;
  if (url) return connectPostgres(url);
  const dir = process.env.PGLITE_DIR;
  if (process.env.NODE_ENV === "production" && !dir) {
    throw new Error("Falta DATABASE_URL: en producción el CRM necesita una base de datos PostgreSQL.");
  }
  return connectEmbedded(dir ?? path.join(process.cwd(), ".data", "pg"));
}

// En "globalThis" para que todas las partes del servidor compartan la misma instancia.
const store = globalThis as unknown as {
  __crmDb?: { backend: Backend; open: Map<string, Db> };
  __crmTenant?: AsyncLocalStorage<Tenant>;
};
const state = () => (store.__crmDb ??= { backend: connect(), open: new Map() });
const active = (store.__crmTenant ??= new AsyncLocalStorage<Tenant>());

/** Ejecuta algo en nombre de una empresa: dentro de `fn`, `db` solo ve los datos de ella. */
export const runInTenant = <T>(tenant: Tenant, fn: () => T): T => active.run(tenant, fn);

/** La empresa en curso, o undefined si no hay ninguna. */
export const activeTenant = () => active.getStore();

/** Base de datos de una empresa concreta. */
export function tenantDb(tenantId: string): Db {
  const { backend, open } = state();
  const name = schemaOf(tenantId);
  let found = open.get(name);
  if (!found) open.set(name, (found = backend.open(name)));
  return found;
}

const lazy = (resolve: () => Db): Db =>
  new Proxy({} as Db, {
    get(_, prop) {
      const real = resolve();
      const value = Reflect.get(real, prop, real);
      return typeof value === "function" ? value.bind(real) : value;
    },
  });

/** Datos comunes de la plataforma. Se conecta en el primer uso, para que compilar no requiera base de datos. */
export const platformDb: Db = lazy(() => state().backend.base);

/** Datos de la empresa en curso. Falla si no hay ninguna, en vez de adivinar. */
export const db: Db = lazy(() => {
  const tenant = active.getStore();
  if (!tenant) throw new Error("Consulta sin empresa: usa scoped(), action() o runInTenant().");
  return tenantDb(tenant.id);
});

export { schema };
