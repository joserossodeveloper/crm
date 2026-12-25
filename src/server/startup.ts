import { migrateDb } from "@/db";
import { secretKey } from "@/lib/crypto";

export async function startup() {
  secretKey(); // Falla al arrancar, y no a mitad de uso, si falta APP_SECRET.
  await migrateDb();
}
