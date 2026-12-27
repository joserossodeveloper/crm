import "server-only";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { activeTenant, db, platformDb } from "@/db";
import { admins, adminSessions, type Tenant } from "@/db/platform";
import { sessions, users, type User } from "@/db/schema";
import { randomToken, sha256 } from "@/lib/crypto";
import { inTenantPath } from "@/lib/slug";
import { requestTenant, scoped } from "./tenants";

const SESSION_HOURS = 30 * 24;
export const SUPPORT_HOURS = 8;
const ADMIN_HOURS = 24;
const ADMIN_COOKIE = "crm_plataforma";
const ADMIN_PATH = "/admin";
/** Recuerda la última empresa, para abrirla al visitar la dirección sin más. No da acceso. */
export const LAST_COOKIE = "crm_ultima";

export type SessionUser = Pick<User, "id" | "name" | "email" | "role" | "isSupport">;

/** Una cookie por empresa: permite tener abiertas varias a la vez sin mezclarlas. */
const cookieOf = (tenant: Tenant) => `crm_${tenant.id.replaceAll("-", "")}`;
const current = () => {
  const tenant = activeTenant();
  if (!tenant) throw new Error("Sesión sin empresa.");
  return tenant;
};

async function setCookie(name: string, value: string, hours: number, path = "/") {
  const https = (await headers()).get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  const expires = new Date(Date.now() + hours * 3_600_000);
  (await cookies()).set(name, value, { httpOnly: true, sameSite: "lax", secure: https, path, expires });
  return expires;
}

/* ------------------------------ Usuarios de una empresa ------------------------------ */

export async function createSession(userId: string, hours = SESSION_HOURS) {
  const tenant = current();
  const token = randomToken();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  const expiresAt = await setCookie(cookieOf(tenant), token, hours);
  await db.insert(sessions).values({ tokenHash: sha256(token), userId, expiresAt });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  await setCookie(LAST_COOKIE, tenant.slug, SESSION_HOURS);
}

export async function destroySession() {
  const jar = await cookies();
  const name = cookieOf(current());
  const token = jar.get(name)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.delete(name);
}

/** Cierra las demás sesiones de un usuario (al cambiar la contraseña o desactivarlo). */
export async function revokeSessions(userId: string, keepCurrent = false) {
  const token = keepCurrent ? (await cookies()).get(cookieOf(current()))?.value : undefined;
  await db
    .delete(sessions)
    .where(
      token ? and(eq(sessions.userId, userId), ne(sessions.tokenHash, sha256(token))) : eq(sessions.userId, userId),
    );
}

/** Quién tiene la sesión abierta en la empresa en curso. Nadie puede entrar a una empresa suspendida. */
export const currentUser = cache(
  scoped(async (): Promise<SessionUser | null> => {
    const tenant = current();
    const token = (await cookies()).get(cookieOf(tenant))?.value;
    if (!token || tenant.status !== "activa") return null;
    const [row] = await db
      .select({ id: users.id, name: users.name, email: users.email, role: users.role, isSupport: users.isSupport })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date()), eq(users.active, true)));
    return row ?? null;
  }),
);

/** Redirige dentro de la empresa en curso. */
export async function tenantRedirect(path: string): Promise<never> {
  const tenant = activeTenant() ?? (await requestTenant());
  redirect(tenant ? inTenantPath(tenant.slug, path) : "/");
}

export async function requireUser(): Promise<SessionUser> {
  return (await currentUser()) ?? tenantRedirect("/entrar");
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  return user.role === "admin" ? user : tenantRedirect("/");
}

/* ------------------------------ Administradores de la plataforma ------------------------------ */

export type PlatformAdmin = { id: string; name: string; email: string };

export async function createAdminSession(adminId: string) {
  const token = randomToken();
  await platformDb.delete(adminSessions).where(lt(adminSessions.expiresAt, new Date()));
  const expiresAt = await setCookie(ADMIN_COOKIE, token, ADMIN_HOURS, ADMIN_PATH);
  await platformDb.insert(adminSessions).values({ tokenHash: sha256(token), adminId, expiresAt });
  await platformDb.update(admins).set({ lastLoginAt: new Date() }).where(eq(admins.id, adminId));
}

export async function destroyAdminSession() {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (token) await platformDb.delete(adminSessions).where(eq(adminSessions.tokenHash, sha256(token)));
  jar.delete({ name: ADMIN_COOKIE, path: ADMIN_PATH });
}

export async function revokeAdminSessions(adminId: string) {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value ?? "";
  await platformDb
    .delete(adminSessions)
    .where(and(eq(adminSessions.adminId, adminId), ne(adminSessions.tokenHash, sha256(token))));
}

export const currentAdmin = cache(async (): Promise<PlatformAdmin | null> => {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  const [row] = await platformDb
    .select({ id: admins.id, name: admins.name, email: admins.email })
    .from(adminSessions)
    .innerJoin(admins, eq(admins.id, adminSessions.adminId))
    .where(and(eq(adminSessions.tokenHash, sha256(token)), gt(adminSessions.expiresAt, new Date())));
  return row ?? null;
});

export const hasAdmins = cache(async () => (await platformDb.select({ id: admins.id }).from(admins).limit(1)).length > 0);

export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await currentAdmin();
  if (admin) return admin;
  redirect((await hasAdmins()) ? "/admin/entrar" : "/configurar");
}
