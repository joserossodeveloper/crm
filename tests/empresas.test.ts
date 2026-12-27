import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db as currentDb, platformDb, runInTenant, schema, schemaOf, tenantDb } from "@/db";
import { migrateAll } from "@/db/migrate";
import { admins, type Tenant, tenants, tenantSlugs } from "@/db/platform";
import { encrypt } from "@/lib/crypto";
import { COUNTRIES } from "@/lib/labels";
import { inTenantPath, isSlug, suggestSlug, TENANT_HEADER } from "@/lib/slug";
import { sign } from "@/lib/whatsapp/signature";
import { inbound } from "./helpers";

/** Un navegador de mentira: la dirección que visita y sus cookies. */
const browser = vi.hoisted(() => ({ slug: "", jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "crm.example.com", "x-forwarded-for": "10.0.0.1", ...(browser.slug && { "x-crm-empresa": browser.slug }) }),
  cookies: async () => ({
    get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name)! } : undefined),
    set: (name: string, value: string) => void browser.jar.set(name, value),
    delete: (name: string | { name: string }) => void browser.jar.delete(typeof name === "string" ? name : name.name),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const background: Promise<unknown>[] = [];
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => Promise<void>) => void background.push(fn()),
}));

const auth = await import("@/server/actions/auth");
const { currentUser } = await import("@/server/auth");
const contactActions = await import("@/server/actions/contacts");
const adjust = await import("@/server/actions/settings");
const sales = await import("@/server/actions/sales");
const panel = await import("@/server/actions/platform");
const { firstAdminFromEnv } = await import("@/server/first-admin");
const provision = await import("@/server/provision");
const { tenantBySlug } = await import("@/server/tenants");
const crm = await import("@/server/queries/crm");
const webhook = await import("@/app/api/whatsapp/webhook/[id]/route");
const thread = await import("@/app/[empresa]/api/bandeja/[id]/route");
const file = await import("@/app/[empresa]/api/archivos/[id]/route");
const exportRoute = await import("@/app/[empresa]/api/contactos/exportar/route");
const searchRoute = await import("@/app/[empresa]/api/buscar/route");

const { contacts, conversations, messages, mediaFiles, quotes, sessions, settings, users } = schema;
const run = randomUUID().slice(0, 6);
const country = { code: "MX", name: "México", currency: "MXN", timezone: "America/Mexico_City" } satisfies (typeof COUNTRIES)[number];
const PASSWORD = "clave-segura-1";

const visit = (tenant: Tenant | null) => void (browser.slug = tenant?.slug ?? "");
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
};
const create = (name: string, admin: { email: string; password?: string }) =>
  provision.createTenant({
    name,
    slug: `${name.toLowerCase()}-${run}-${randomUUID().slice(0, 4)}`,
    country,
    admin: { name: `Jefa de ${name}`, email: admin.email, password: admin.password ?? PASSWORD },
    demo: false,
  });
const enter = async (tenant: Tenant, email: string, password = PASSWORD) => {
  visit(tenant);
  return auth.login(form({ email, password }));
};
const fresh = async (t: Tenant) => (await tenantBySlug(t.slug))!;

let norte: Tenant;
let sur: Tenant;
const adminEmail = `agencia-${run}@example.com`;
let adminId = "";

beforeAll(async () => {
  await migrateAll();
  norte = await create("Norte", { email: `ana-${run}@norte.example` });
  sur = await create("Sur", { email: `luis-${run}@sur.example` });
});
beforeEach(() => {
  browser.jar.clear();
  visit(null);
});

const quote = (token: string) => ({ number: `P-${token.slice(0, 5)}`, publicToken: token, status: "enviada" as const, issueDate: "2026-12-01", currency: "MXN" });

/** Contacto, conversación, archivo y cotización que solo existen en Sur. */
async function seedSur() {
  const db = tenantDb(sur.id);
  const [contact] = await db.insert(contacts).values({ name: "Secreto de Sur", phone: "+525500000001" }).returning();
  const [conversation] = await db.insert(conversations).values({ contactId: contact!.id }).returning();
  const [media] = await db.insert(mediaFiles).values({ mime: "text/plain", size: 7, status: "listo", data: Buffer.from("secreto") }).returning();
  const token = randomUUID().replaceAll("-", "");
  await db.insert(quotes).values({ ...quote(token), contactId: contact!.id });
  return { contact: contact!, conversation: conversation!, media: media!, token };
}

describe("separación de datos", () => {
  it("una consulta sin empresa falla en vez de elegir una", () => {
    expect(() => currentDb.select()).toThrow(/sin empresa/);
  });

  it("cada empresa ve solo lo suyo, aunque trabajen a la vez", async () => {
    const add = (t: Tenant, i: number) =>
      runInTenant(t, async () => {
        await currentDb.insert(contacts).values({ name: `${t.name} ${i}` });
        await currentDb.transaction(async (tx) => {
          await tx.insert(contacts).values({ name: `${t.name} tx ${i}` });
        });
        return (await currentDb.select({ name: contacts.name }).from(contacts)).every((c) => c.name.startsWith(t.name));
      });
    const jobs = Array.from({ length: 40 }, (_, i) => add(i % 2 ? norte : sur, i));
    expect((await Promise.all(jobs)).every(Boolean)).toBe(true);
    expect(await tenantDb(norte.id).select().from(contacts)).toHaveLength(40);
    expect(await tenantDb(sur.id).select().from(contacts)).toHaveLength(40);
  });

  it("con sesión en Norte no se llega a los registros de Sur por ningún camino", async () => {
    const secret = await seedSur();
    expect(await enter(norte, `ana-${run}@norte.example`)).toMatchObject({ ok: true });

    // Pantallas y acciones de Norte, con identificadores de Sur.
    expect(await crm.getContact(secret.contact.id)).toBeNull();
    expect(await crm.getQuoteByToken(secret.token)).toBeFalsy();
    await contactActions.deleteContact({ id: secret.contact.id });
    expect(await tenantDb(sur.id).select().from(contacts).where(eq(contacts.id, secret.contact.id))).toHaveLength(1);
    expect(await sales.respondQuote(secret.token, true)).toMatchObject({ ok: false });

    // Acciones enviadas a la dirección de Sur.
    visit(sur);
    expect(await currentUser()).toBeNull();
    expect(await contactActions.saveContact({ name: "Intruso" } as never)).toMatchObject({ ok: false });
    expect(await adjust.disconnectWhatsApp({})).toMatchObject({ ok: false });

    // Rutas /api, incluso falsificando la cabecera interna.
    const req = (path: string) => new NextRequest(`https://crm.example.com${path}`, { headers: { [TENANT_HEADER]: norte.slug } });
    const at = <P extends object>(t: Tenant, params: P) => ({ params: Promise.resolve({ empresa: t.slug, ...params }) });
    for (const header of [norte, sur]) {
      visit(header);
      expect((await thread.GET(req("/x"), at(sur, { id: secret.conversation.id }))).status).toBe(401);
      expect((await file.GET(req("/x"), at(sur, { id: secret.media.id }))).status).toBe(401);
      expect((await searchRoute.GET(req("/x?q=Secreto"), at(sur, {}) as never)).status).toBe(401);
      expect((await exportRoute.GET(req("/x"), at(sur, {}) as never)).status).not.toBe(200);
      expect((await thread.GET(req("/x"), at(norte, { id: secret.conversation.id }))).status).toBe(404);
      expect((await file.GET(req("/x"), at(norte, { id: secret.media.id }))).status).toBe(404);
      const found = await (await searchRoute.GET(req("/x?q=Secreto"), at(norte, {}) as never)).text();
      expect(found).not.toContain("Secreto de Sur");
    }
  });

  it("la sesión de una empresa no sirve en otra aunque se copie la cookie", async () => {
    await enter(norte, `ana-${run}@norte.example`);
    const token = browser.jar.get(`crm_${norte.id.replaceAll("-", "")}`)!;
    expect(token).toBeTruthy();
    expect((await currentUser())?.email).toBe(`ana-${run}@norte.example`);
    browser.jar.set(`crm_${sur.id.replaceAll("-", "")}`, token);
    visit(sur);
    expect(await currentUser()).toBeNull();
  });
});

describe("entrada", () => {
  it("la clave de una empresa no abre otra que tenga el mismo correo", async () => {
    const email = `doble-${run}@example.com`;
    const a = await create("Alfa", { email, password: "clave-de-alfa" });
    const b = await create("Beta", { email, password: "clave-de-beta" });
    expect(await enter(b, email, "clave-de-alfa")).toMatchObject({ ok: false });
    visit(null);
    expect(await auth.login(form({ email, password: "clave-de-alfa" }))).toMatchObject({ ok: true, redirectTo: `/${a.slug}` });
    visit(b);
    expect(await currentUser()).toBeNull();
  });

  it("si la misma persona trabaja en varias, elige; las suspendidas no aparecen", async () => {
    const email = `varias-${run}@example.com`;
    const made = [await create("Uno", { email }), await create("Dos", { email }), await create("Tres", { email })];
    await provision.setTenantStatus(made[2]!.id, "suspendida");
    const result = await auth.login(form({ email, password: PASSWORD }));
    const choices = (result as { data?: { choices: { name: string }[] } }).data?.choices.map((c) => c.name).sort();
    expect(choices).toEqual(["Dos", "Uno"]);
    for (const t of made.slice(0, 2)) {
      visit(t);
      expect((await currentUser())?.email).toBe(email);
    }
    expect(browser.jar.has(`crm_${made[2]!.id.replaceAll("-", "")}`)).toBe(false);
  });

  it("frena los intentos repetidos", async () => {
    const email = `fuerza-${run}@example.com`;
    let last: Awaited<ReturnType<typeof auth.login>> | undefined;
    for (let i = 0; i < 12; i++) last = await auth.login(form({ email, password: "mala-clave" }));
    expect(last).toMatchObject({ ok: false, error: expect.stringContaining("Demasiados") });
  });

  it("cerrar sesión en una empresa no cierra la otra", async () => {
    const email = `salir-${run}@example.com`;
    const [a, b] = [await create("Sale", { email }), await create("Queda", { email })];
    await auth.login(form({ email, password: PASSWORD }));
    visit(a);
    await auth.logout();
    expect(await currentUser()).toBeNull();
    visit(b);
    expect(await currentUser()).not.toBeNull();
  });
});

describe("panel de la plataforma", () => {
  const signInPanel = async () => {
    const { createAdminSession } = await import("@/server/auth");
    if (!adminId) {
      const { hashPassword } = await import("@/lib/crypto");
      const [row] = await platformDb.insert(admins).values({ name: "Agencia", email: adminEmail, passwordHash: await hashPassword(PASSWORD) }).returning();
      adminId = row!.id;
    }
    await createAdminSession(adminId);
  };

  it("nadie de una empresa puede usarlo, ni siquiera su administrador", async () => {
    await enter(norte, `ana-${run}@norte.example`);
    const denied = { ok: false, error: expect.stringContaining("sesión") };
    expect(await panel.createTenant({ name: "X", slug: "xx-1", country: "MX", adminName: "X", email: "x@x.co", password: PASSWORD } as never)).toMatchObject(denied);
    expect(await panel.setTenantStatus({ id: sur.id, status: "suspendida" })).toMatchObject(denied);
    expect(await panel.updateTenant({ id: sur.id, name: "Y", slug: "yy-1" })).toMatchObject(denied);
    expect(await panel.enterTenant({ id: sur.id })).toMatchObject(denied);
    expect((await fresh(sur)).status).toBe("activa");
  });

  it("la cuenta indicada al instalar se crea una sola vez", async () => {
    const install = async (email: string, password: string) => {
      vi.stubEnv("ADMIN_EMAIL", email);
      vi.stubEnv("ADMIN_PASSWORD", password);
      await firstAdminFromEnv().finally(() => vi.unstubAllEnvs());
    };
    await expect(install(adminEmail, "corta")).rejects.toThrow(/8 caracteres/);
    await install(adminEmail.toUpperCase(), PASSWORD);
    const created = await platformDb.select().from(admins);
    expect(created).toMatchObject([{ name: "Administrador", email: adminEmail }]);
    // Al reiniciar no cambia nada, aunque los valores sean otros o ya no sirvan.
    await install(`otra-${run}@example.com`, "corta");
    expect(await platformDb.select().from(admins)).toEqual(created);
    adminId = created[0]!.id;
  });

  it("la configuración inicial se cierra después del primer administrador", async () => {
    await signInPanel();
    const result = await panel.setup(form({ name: "Otro", email: `otro-${run}@example.com`, password: PASSWORD }));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("ya está configurada") });
  });

  it("el administrador de la plataforma entra con su clave y no con otra", async () => {
    await signInPanel();
    browser.jar.clear();
    expect(await panel.adminLogin(form({ email: adminEmail, password: "otra-clave-9" }))).toMatchObject({ ok: false });
    expect(await panel.adminLogin(form({ email: `ana-${run}@norte.example`, password: PASSWORD }))).toMatchObject({ ok: false });
    expect(await panel.adminLogin(form({ email: adminEmail, password: PASSWORD }))).toMatchObject({ ok: true, redirectTo: "/admin" });
  });

  it("crea una empresa lista para usar y rechaza direcciones repetidas o reservadas", async () => {
    await signInPanel();
    const slug = `nueva-${run}`;
    const values = { name: "Nueva", slug, country: "MX", adminName: "Eva", email: `eva-${run}@example.com`, password: PASSWORD, demo: "on" };
    expect(await panel.createTenant(form(values))).toMatchObject({ ok: true });
    const created = (await tenantBySlug(slug))!;
    expect(await tenantDb(created.id).select().from(settings)).toMatchObject([{ companyName: "Nueva", country: "MX", currency: "MXN" }]);
    expect((await tenantDb(created.id).select().from(contacts)).length).toBeGreaterThan(0);
    expect(await enter(created, values.email)).toMatchObject({ ok: true });

    const before = (await platformDb.select().from(tenants)).length;
    for (const bad of [slug, "admin", "api", "con espacios", "../x", "a"]) {
      expect(await panel.createTenant(form({ ...values, slug: bad })), bad).toMatchObject({ ok: false });
    }
    expect(await platformDb.select().from(tenants)).toHaveLength(before);
  });

  it("dos altas simultáneas con la misma dirección dejan una sola, sin restos", async () => {
    const slug = `carrera-${run}`;
    const attempt = () => provision.createTenant({ name: "Carrera", slug, country, admin: { name: "C", email: "c@example.com", password: PASSWORD }, demo: false });
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const { rows } = (await platformDb.execute("select schema_name from information_schema.schemata where schema_name like 'emp\\_%'")) as unknown as { rows: { schema_name: string }[] };
    const known = new Set((await platformDb.select({ id: tenants.id }).from(tenants)).map((t) => schemaOf(t.id)));
    // Otros archivos de prueba pueden estar creando su empresa a la vez en la misma base.
    if (!process.env.DATABASE_URL) expect(rows.filter((r) => !known.has(r.schema_name))).toEqual([]);
  });

  it("al cambiar la dirección, la anterior sigue llevando a la empresa y nadie más puede tomarla", async () => {
    await signInPanel();
    const t = await create("Mudanza", { email: `m-${run}@example.com` });
    const next = `mudada-${run}`;
    expect(await panel.updateTenant(form({ id: t.id, name: "Mudada", slug: next }))).toMatchObject({ ok: true });
    expect(await tenantBySlug(t.slug)).toMatchObject({ id: t.id, slug: next, name: "Mudada" });
    expect(await panel.updateTenant(form({ id: sur.id, name: "Sur", slug: t.slug }))).toMatchObject({ ok: false });
    expect(await panel.updateTenant(form({ id: t.id, name: "Mudada", slug: t.slug }))).toMatchObject({ ok: true });
    expect(await platformDb.select().from(tenantSlugs).where(eq(tenantSlugs.tenantId, t.id))).toHaveLength(2);
  });

  it("suspender corta las sesiones abiertas y los enlaces; reactivar los devuelve", async () => {
    await signInPanel();
    const email = `pausa-${run}@example.com`;
    const t = await create("Pausa", { email });
    const token = randomUUID().replaceAll("-", "");
    await tenantDb(t.id).insert(quotes).values(quote(token));
    await enter(t, email);
    expect(await currentUser()).not.toBeNull();
    await panel.setTenantStatus({ id: t.id, status: "suspendida" });
    expect(await currentUser()).toBeNull();
    expect(await contactActions.saveContact({ name: "Nadie" } as never)).toMatchObject({ ok: false, error: expect.stringContaining("suspendida") });
    expect(await enter(t, email)).toMatchObject({ ok: false, error: expect.stringContaining("suspendida") });
    expect(await sales.respondQuote(token, true)).toMatchObject({ ok: false });
    expect(await panel.enterTenant({ id: t.id })).toMatchObject({ ok: false });
    await panel.setTenantStatus({ id: t.id, status: "activa" });
    expect(await currentUser()).not.toBeNull();
    expect(await sales.respondQuote(token, true)).toMatchObject({ ok: true });
  });

  it("el acceso de soporte es temporal, visible y la empresa no lo puede usar ni editar", async () => {
    await signInPanel();
    for (let i = 0; i < 2; i++) expect(await panel.enterTenant({ id: norte.id })).toMatchObject({ ok: true, redirectTo: `/${norte.slug}` });
    visit(norte);
    expect(await currentUser()).toMatchObject({ role: "admin", isSupport: true });
    const db = tenantDb(norte.id);
    const support = await db.select().from(users).where(eq(users.isSupport, true));
    expect(support).toHaveLength(1);
    for (const s of await db.select().from(sessions).where(eq(sessions.userId, support[0]!.id))) {
      expect(s.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(8 * 3_600_000);
    }
    // No recibe trabajo ni aparece para asignar.
    expect((await crm.getTeam()).map((u) => u.id)).not.toContain(support[0]!.id);

    browser.jar.clear();
    await enter(norte, `ana-${run}@norte.example`);
    const edit = { id: support[0]!.id, name: "Mío", email: "mio@example.com", role: "admin", active: true, password: PASSWORD } as const;
    expect(await adjust.saveUser(edit)).toMatchObject({ ok: false });
    expect(await enter(norte, support[0]!.email)).toMatchObject({ ok: false });
  });
});

describe("webhook de cada empresa", () => {
  const connect = (t: Tenant, phoneId: string, secret: string) =>
    tenantDb(t.id)
      .update(settings)
      .set({ waPhoneNumberId: phoneId, waWabaId: "1", waAccessTokenEnc: encrypt("t"), waAppSecretEnc: encrypt(secret), waVerifyToken: `ver-${secret}`, welcomeEnabled: true, welcomeMessage: "Bienvenida" })
      .where(eq(settings.id, 1));
  const post = async (id: string, secret: string, text = "Hola") => {
    const body = JSON.stringify(inbound({ text: { body: text } }));
    const req = new NextRequest(`https://crm.example.com/api/whatsapp/webhook/${id}`, { method: "POST", body, headers: { "x-hub-signature-256": sign(body, secret) } });
    const res = await webhook.POST(req, { params: Promise.resolve({ id }) });
    await Promise.all(background.splice(0));
    return res.status;
  };
  const texts = async (t: Tenant) => (await tenantDb(t.id).select({ body: messages.body }).from(messages)).map((m) => m.body);

  it("un mensaje solo entra en su empresa y con la clave de su app", async () => {
    await connect(norte, "106540352242922", "clave-norte");
    await connect(sur, "106540352242922", "clave-sur");
    expect(await post(norte.id, "clave-norte", "para norte")).toBe(200);
    expect(await texts(norte)).toContain("para norte");
    expect(await texts(sur)).not.toContain("para norte");
    expect(await post(sur.id, "clave-norte", "cruzado")).toBe(401);
    expect(await texts(sur)).not.toContain("cruzado");
    expect(await post(randomUUID(), "clave-norte")).toBe(404);
    expect(await post("no-es-id", "clave-norte")).toBe(404);
    const verify = (t: Tenant, token: string) =>
      webhook.GET(new NextRequest(`https://crm.example.com/w?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=7`), { params: Promise.resolve({ id: t.id }) });
    expect((await verify(sur, "ver-clave-sur")).status).toBe(200);
    expect((await verify(sur, "ver-clave-norte")).status).toBe(403);
  });

  it("una empresa suspendida guarda los mensajes pero no responde", async () => {
    const t = await create("Callada", { email: `callada-${run}@example.com` });
    await connect(t, "106540352242922", "clave-callada");
    await provision.setTenantStatus(t.id, "suspendida");
    expect(await post(t.id, "clave-callada", "¿siguen ahí?")).toBe(200);
    expect(await texts(t)).toEqual(["¿siguen ahí?"]);
  });
});

it("propone y valida direcciones", () => {
  expect(suggestSlug("Café del Norte, S.A.")).toBe("cafe-del-norte-s-a");
  expect(["cafe-norte", "a1", "x".repeat(40)].every(isSlug)).toBe(true);
  expect(["a", "-a", "a-", "Café", "a b", "a/b", "x".repeat(41), "admin", "entrar", ""].some(isSlug)).toBe(false);
  expect(inTenantPath("cafe", "/")).toBe("/cafe");
  expect(inTenantPath("cafe", "/contactos?q=1")).toBe("/cafe/contactos?q=1");
});
