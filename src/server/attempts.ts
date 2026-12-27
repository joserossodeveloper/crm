import "server-only";
import { eq, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { platformDb } from "@/db";
import { loginAttempts } from "@/db/platform";
import { sha256 } from "@/lib/crypto";

const WINDOW_MIN = 15;

/** Dos límites: uno estricto por IP y correo, y otro por correo contra ataques desde muchas IP. */
async function attemptKeys(email: string) {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  return [
    { key: sha256(`${ip}|${email}`), max: 8 },
    { key: sha256(`correo|${email}`), max: 50 },
  ];
}

export async function tooManyAttempts(email: string) {
  for (const { key, max } of await attemptKeys(email)) {
    const [row] = await platformDb.select().from(loginAttempts).where(eq(loginAttempts.key, key));
    if (row && row.resetAt > new Date() && row.count >= max) return true;
  }
  return false;
}

export async function recordFailedAttempt(email: string) {
  const resetAt = new Date(Date.now() + WINDOW_MIN * 60_000);
  for (const { key } of await attemptKeys(email)) {
    await platformDb
      .insert(loginAttempts)
      .values({ key, count: 1, resetAt })
      .onConflictDoUpdate({
        target: loginAttempts.key,
        set: {
          count: sql`case when ${loginAttempts.resetAt} < now() then 1 else ${loginAttempts.count} + 1 end`,
          resetAt: sql`case when ${loginAttempts.resetAt} < now() then excluded.reset_at else ${loginAttempts.resetAt} end`,
        },
      });
  }
}

export async function clearAttempts(email: string) {
  const [own] = await attemptKeys(email);
  await platformDb.delete(loginAttempts).where(eq(loginAttempts.key, own!.key));
}
