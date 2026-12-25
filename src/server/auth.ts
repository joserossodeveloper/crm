import "server-only";
import { and, eq, gt, lt, ne, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { loginAttempts, sessions, users, type User } from "@/db/schema";
import { randomToken, sha256 } from "@/lib/crypto";

const COOKIE = "crm_sesion";
const SESSION_DAYS = 30;
const ATTEMPT_WINDOW_MIN = 15;

export type SessionUser = Pick<User, "id" | "name" | "email" | "role">;

export async function createSession(userId: string) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, expiresAt });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  const https = (await headers()).get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: https,
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.delete(COOKIE);
}

/** Cierra las demás sesiones de un usuario (al cambiar la contraseña o desactivarlo). */
export async function revokeSessions(userId: string, keepCurrent = false) {
  const token = keepCurrent ? (await cookies()).get(COOKIE)?.value : undefined;
  await db
    .delete(sessions)
    .where(
      token ? and(eq(sessions.userId, userId), ne(sessions.tokenHash, sha256(token))) : eq(sessions.userId, userId),
    );
}

export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date()), eq(users.active, true)));
  return row ?? null;
});

export const hasUsers = cache(async () => (await db.select({ id: users.id }).from(users).limit(1)).length > 0);

export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (user) return user;
  redirect((await hasUsers()) ? "/entrar" : "/configurar");
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}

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
    const [row] = await db.select().from(loginAttempts).where(eq(loginAttempts.key, key));
    if (row && row.resetAt > new Date() && row.count >= max) return true;
  }
  return false;
}

export async function recordFailedAttempt(email: string) {
  const resetAt = new Date(Date.now() + ATTEMPT_WINDOW_MIN * 60_000);
  for (const { key } of await attemptKeys(email)) {
    await db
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
  await db.delete(loginAttempts).where(eq(loginAttempts.key, own!.key));
}
