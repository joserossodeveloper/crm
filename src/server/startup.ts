import { sql } from "drizzle-orm";
import { platformDb } from "@/db";
import { migrateAll } from "@/db/migrate";
import { secretKey } from "@/lib/crypto";
import { firstAdminFromEnv } from "./first-admin";

const ATTEMPTS = 30;

/** Al reiniciar el servidor, PostgreSQL puede tardar más que el CRM en estar listo. */
async function waitForDatabase() {
  for (let attempt = 1; ; attempt++) {
    try {
      await platformDb.execute(sql`select 1`);
      return;
    } catch (err) {
      if (!process.env.DATABASE_URL || attempt === ATTEMPTS) throw err;
      if (attempt === 1) console.warn("[inicio] La base de datos no responde todavía; se seguirá intentando un minuto.");
      await new Promise((done) => setTimeout(done, 2000));
    }
  }
}

export async function startup() {
  try {
    secretKey(); // Falla al arrancar, y no a mitad de uso, si falta APP_SECRET.
    await waitForDatabase();
    await migrateAll();
    await firstAdminFromEnv();
  } catch (err) {
    if (process.env.NODE_ENV !== "production") throw err;
    // Next seguiría encendido respondiendo errores. Al salir, Docker o el alojamiento lo reinician.
    console.error("[inicio] El CRM no pudo arrancar:", err);
    process.exit(1);
  }
}
