import "server-only";
import { eq, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { type NextRequest, NextResponse } from "next/server";
import { cache } from "react";
import { activeTenant, platformDb, runInTenant, schemaOf } from "@/db";
import { type Tenant, tenants, tenantSlugs } from "@/db/platform";
import { isSlug, TENANT_HEADER } from "@/lib/slug";

const columns = { id: tenants.id, slug: tenants.slug, name: tenants.name, status: tenants.status };

/** Busca por la dirección actual o por una anterior. */
export async function tenantBySlug(slug: string): Promise<Tenant | null> {
  const wanted = slug.toLowerCase();
  if (!isSlug(wanted)) return null;
  const [row] = await platformDb
    .select(columns)
    .from(tenantSlugs)
    .innerJoin(tenants, eq(tenants.id, tenantSlugs.tenantId))
    .where(eq(tenantSlugs.slug, wanted));
  return row ?? null;
}

export async function tenantById(id: string): Promise<Tenant | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await platformDb.select(columns).from(tenants).where(eq(tenants.id, id));
  return row ?? null;
}

/** La empresa de la petición en curso, según la dirección que se visita. */
export const requestTenant = cache(async (): Promise<Tenant | null> => {
  const slug = (await headers()).get(TENANT_HEADER);
  return slug ? tenantBySlug(slug) : null;
});

/** Prepara una función que lee o escribe datos para que trabaje siempre con la empresa en curso. */
export function scoped<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return async (...args) => {
    if (activeTenant()) return fn(...args);
    const tenant = await requestTenant();
    if (!tenant) notFound();
    return runInTenant(tenant, () => fn(...args));
  };
}

/** Lo mismo para las rutas /<empresa>/api/..., que toman la empresa de su dirección. */
export function tenantRoute<C extends { params: Promise<{ empresa: string }> }>(
  handler: (req: NextRequest, ctx: C) => Promise<Response>,
) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    const tenant = await tenantBySlug((await ctx.params).empresa);
    if (!tenant) return NextResponse.json({ error: "Empresa no encontrada" }, { status: 404 });
    return runInTenant(tenant, () => handler(req, ctx));
  };
}

export type Account = { tenant: Tenant; userId: string; passwordHash: string; active: boolean };

/** Personas con ese correo en las empresas indicadas. Cada empresa guarda su propia contraseña. */
export async function accountsFor(email: string, within: Tenant[]): Promise<Account[]> {
  if (!within.length) return [];
  const parts = within.map(
    (t) => sql`select ${t.id}::text as tenant, id::text as user_id, password_hash, active
      from ${sql.identifier(schemaOf(t.id))}.users where email = ${email} and not is_support`,
  );
  const { rows } = (await platformDb.execute(sql.join(parts, sql` union all `))) as unknown as {
    rows: { tenant: string; user_id: string; password_hash: string; active: boolean }[];
  };
  return rows.map((r) => ({
    tenant: within.find((t) => t.id === r.tenant)!,
    userId: r.user_id,
    passwordHash: r.password_hash,
    active: r.active,
  }));
}

export const activeTenants = () => platformDb.select(columns).from(tenants).where(eq(tenants.status, "activa"));
