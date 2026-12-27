import { sql } from "drizzle-orm";
import { z } from "zod";
import { platformDb } from "@/db";
import { admins } from "@/db/platform";
import { hashPassword } from "@/lib/crypto";
import * as f from "@/lib/fields";

export const adminAccount = z.object({ name: f.required("Escribe tu nombre.", 120), email: f.requiredEmail, password: f.password });

/** Crea a quien administra la plataforma. Solo si todavía no hay nadie; si ya lo hay, devuelve null. */
export async function createFirstAdmin({ password, ...v }: z.output<typeof adminAccount>): Promise<string | null> {
  return platformDb.transaction(async (tx) => {
    // Dos registros simultáneos no crean dos administradores.
    await tx.execute(sql`lock table ${admins} in exclusive mode`);
    const [existing] = await tx.select({ id: admins.id }).from(admins).limit(1);
    if (existing) return null;
    const [created] = await tx.insert(admins).values({ ...v, passwordHash: await hashPassword(password) }).returning({ id: admins.id });
    return created!.id;
  });
}

/**
 * Al instalarlo en un servidor, la cuenta puede venir en ADMIN_EMAIL y ADMIN_PASSWORD. Se crea antes de atender
 * la primera visita: así nadie que abra la dirección antes que su dueño se queda con el panel.
 */
export async function firstAdminFromEnv() {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
  // En los demás arranques esos valores ya no cuentan, aunque sigan ahí.
  const [existing] = await platformDb.select({ id: admins.id }).from(admins).limit(1);
  if (existing) return;
  const account = adminAccount.safeParse({ name: ADMIN_NAME || "Administrador", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  if (!account.success) throw new Error(`Revisa ADMIN_EMAIL y ADMIN_PASSWORD: ${account.error.issues.map((i) => i.message).join(" ")}`);
  await createFirstAdmin(account.data);
}
