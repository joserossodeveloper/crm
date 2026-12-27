import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, platformDb, runInTenant, schemaOf } from "@/db";
import { migrateTenant } from "@/db/migrate";
import { type Tenant, tenants, tenantSlugs } from "@/db/platform";
import { settings, users } from "@/db/schema";
import { hashPassword } from "@/lib/crypto";
import type { COUNTRIES } from "@/lib/labels";
import { UserError } from "./action";
import { createSession, type PlatformAdmin, SUPPORT_HOURS } from "./auth";
import { loadDemoData } from "./demo";
import { ensureStages, loadSettings } from "./settings";

const SLUG_TAKEN = () => new UserError("Esa dirección ya la usa o la usó otra empresa.", { slug: "Elige otra." });

/** Postgres avisa con el código 23505 cuando dos empresas piden la misma dirección a la vez. */
const isDuplicate = (err: unknown): boolean =>
  err instanceof Error && ((err as { code?: string }).code === "23505" || isDuplicate(err.cause));

export type NewTenant = {
  name: string;
  slug: string;
  country: (typeof COUNTRIES)[number];
  admin: { name: string; email: string; password: string };
  demo: boolean;
};

/** Crea la empresa con sus tablas y su administrador. Solo aparece en la lista cuando está completa. */
export async function createTenant(input: NewTenant): Promise<Tenant> {
  const [taken] = await platformDb.select().from(tenantSlugs).where(eq(tenantSlugs.slug, input.slug));
  if (taken) throw SLUG_TAKEN();
  const tenant: Tenant = { id: randomUUID(), slug: input.slug, name: input.name, status: "activa" };
  try {
    await migrateTenant(tenant.id);
    const passwordHash = await hashPassword(input.admin.password);
    await runInTenant(tenant, async () => {
      await loadSettings();
      await db
        .update(settings)
        .set({
          companyName: input.name,
          companyEmail: input.admin.email,
          country: input.country.code,
          currency: input.country.currency,
          timezone: input.country.timezone,
        })
        .where(eq(settings.id, 1));
      await ensureStages();
      const [admin] = await db
        .insert(users)
        .values({ name: input.admin.name, email: input.admin.email, passwordHash, role: "admin" })
        .returning({ id: users.id });
      if (input.demo) await loadDemoData(admin!.id);
    });
    await platformDb.transaction(async (tx) => {
      await tx.insert(tenants).values(tenant);
      await tx.insert(tenantSlugs).values({ slug: tenant.slug, tenantId: tenant.id });
    });
    return tenant;
  } catch (err) {
    // El esquema se acaba de crear con un identificador nuevo: no puede contener datos de nadie.
    await platformDb.execute(sql`drop schema if exists ${sql.identifier(schemaOf(tenant.id))} cascade`);
    throw isDuplicate(err) ? SLUG_TAKEN() : err;
  }
}

/** Cambia el nombre o la dirección. La dirección anterior sigue llevando a la empresa. */
export async function updateTenant(id: string, { name, slug }: { name: string; slug: string }) {
  try {
    await platformDb.transaction(async (tx) => {
      const [owner] = await tx.select().from(tenantSlugs).where(eq(tenantSlugs.slug, slug));
      if (owner && owner.tenantId !== id) throw SLUG_TAKEN();
      if (!owner) await tx.insert(tenantSlugs).values({ slug, tenantId: id });
      await tx.update(tenants).set({ name, slug }).where(eq(tenants.id, id));
    });
  } catch (err) {
    throw isDuplicate(err) ? SLUG_TAKEN() : err;
  }
}

export async function setTenantStatus(id: string, status: Tenant["status"]) {
  await platformDb
    .update(tenants)
    .set({ status, suspendedAt: status === "suspendida" ? new Date() : null })
    .where(eq(tenants.id, id));
}

/** Abre una sesión corta de soporte. Queda a la vista de la empresa en Ajustes > Equipo. */
export async function enterAsSupport(tenant: Tenant, admin: PlatformAdmin) {
  await runInTenant(tenant, async () => {
    // El dominio ".invalid" no existe: nadie puede registrarlo ni entrar con él.
    const email = `soporte-${admin.id}@plataforma.invalid`;
    const [user] = await db
      .insert(users)
      .values({ name: `Soporte (${admin.name})`, email, passwordHash: "sin-contraseña", role: "admin", isSupport: true })
      .onConflictDoUpdate({ target: users.email, set: { name: `Soporte (${admin.name})`, active: true } })
      .returning({ id: users.id });
    await createSession(user!.id, SUPPORT_HOURS);
  });
}

export type TenantRow = Tenant & {
  createdAt: Date;
  people: number;
  contacts: number;
  whatsapp: string | null;
  lastMessageAt: Date | null;
};

/** La lista del panel, con un resumen de cada empresa. No lee mensajes ni datos de clientes. */
export async function listTenants(): Promise<TenantRow[]> {
  const list = await platformDb.select().from(tenants).orderBy(desc(tenants.createdAt));
  if (!list.length) return [];
  const parts = list.map((t) => {
    const table = (name: string) => sql`${sql.identifier(schemaOf(t.id))}.${sql.identifier(name)}`;
    return sql`select ${t.id}::text as id,
      (select count(*)::int from ${table("users")} where active and not is_support) as people,
      (select count(*)::int from ${table("contacts")}) as contacts,
      (select coalesce(wa_display_phone, wa_phone_number_id) from ${table("settings")} where wa_access_token_enc is not null limit 1) as whatsapp,
      (select max(last_message_at) from ${table("conversations")}) as last`;
  });
  const { rows } = (await platformDb.execute(sql.join(parts, sql` union all `))) as unknown as {
    rows: { id: string; people: number; contacts: number; whatsapp: string | null; last: string | Date | null }[];
  };
  const byId = new Map(rows.map((r) => [r.id, r]));
  return list.map((t) => {
    const r = byId.get(t.id)!;
    return { ...t, people: r.people, contacts: r.contacts, whatsapp: r.whatsapp, lastMessageAt: r.last ? new Date(r.last) : null };
  });
}

/** Direcciones anteriores de cada empresa, para mostrarlas al editarla. */
export async function oldSlugs(ids: string[]): Promise<Map<string, string[]>> {
  if (!ids.length) return new Map();
  const rows = await platformDb
    .select({ slug: tenantSlugs.slug, id: tenants.id })
    .from(tenantSlugs)
    .innerJoin(tenants, eq(tenants.id, tenantSlugs.tenantId))
    .where(and(inArray(tenants.id, ids), sql`${tenantSlugs.slug} <> ${tenants.slug}`));
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.id, [...(out.get(r.id) ?? []), r.slug]);
  return out;
}
