import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import { decrypt } from "@/lib/crypto";
import { TENANT_HEADER } from "@/lib/slug";
import { sign } from "@/lib/whatsapp/signature";
import { APP_SECRET, connectWhatsApp as seedConnection, db, fakeGraph, inbound, PHONE_ID, resetDb, TENANT } from "./helpers";

const session = vi.hoisted(() => ({ user: null as { id: string; name: string; email: string; role: "admin" | "vendedor"; isSupport: boolean } | null }));
vi.mock("@/server/auth", () => ({ currentUser: async () => session.user, revokeSessions: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "crm.example.com", [TENANT_HEADER]: TENANT.slug }) }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => Promise<void>) => void fn(),
}));

const contactActions = await import("@/server/actions/contacts");
const sales = await import("@/server/actions/sales");
const adjust = await import("@/server/actions/settings");
const inbox = await import("@/server/actions/inbox");
const { report, dashboard } = await import("@/server/queries/reports");
const webhook = await import("@/app/api/whatsapp/webhook/[id]/route");

const { activities, companies, contacts, conversations, deals, messages, pipelineStages, quotes, settings, tags, tasks, users, webhookEvents } = schema;

async function signIn(role: "admin" | "vendedor" = "admin") {
  const [user] = await db.insert(users).values({ name: "Laura Méndez", email: `${role}@example.com`, passwordHash: "x", role }).returning();
  session.user = { id: user!.id, name: user!.name, email: user!.email, role, isSupport: false };
  return user!;
}
const newContact = async (name: string, more: Partial<typeof contacts.$inferInsert> = {}) =>
  (await db.insert(contacts).values({ name, ...more }).returning())[0]!;
const stageOf = async (kind: "abierta" | "ganada" | "perdida") =>
  (await db.select().from(pipelineStages).where(eq(pipelineStages.kind, kind)).orderBy(pipelineStages.position))[0]!;

const hookUrl = `https://crm.example.com/api/whatsapp/webhook/${TENANT.id}`;
const hookCtx = { params: Promise.resolve({ id: TENANT.id }) };

let close: (() => Promise<unknown>) | undefined;
beforeEach(async () => {
  await resetDb();
  await db.delete(tags);
  await db.update(settings).set({ country: "MX", currency: "MXN", timezone: "America/Mexico_City" }).where(eq(settings.id, 1));
  session.user = null;
});
afterEach(async () => {
  await close?.();
  close = undefined;
});

describe("permisos", () => {
  it("sin sesión no se ejecuta ninguna acción", async () => {
    const result = await contactActions.saveContact({ name: "Intruso" } as never);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("sesión") });
    expect(await db.select().from(contacts)).toHaveLength(0);
  });

  it("un vendedor no puede borrar, conectar WhatsApp ni crear usuarios", async () => {
    await signIn("vendedor");
    const contact = await newContact("Ana");
    const attempts = [
      contactActions.deleteContact({ id: contact.id }),
      adjust.connectWhatsApp({ phoneNumberId: "12345678", wabaId: "12345678", accessToken: "x", appSecret: "" }),
      adjust.saveUser({ id: "", name: "Otro", email: "otro@example.com", role: "admin", active: true, password: "12345678" }),
      adjust.removeDemoData({}),
    ];
    for (const result of await Promise.all(attempts)) {
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("administrador") });
    }
    expect(await db.select().from(contacts)).toHaveLength(1);
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("nadie puede quitarse a sí mismo el rol de administrador", async () => {
    const me = await signIn();
    const result = await adjust.saveUser({ id: me.id, name: me.name, email: me.email, role: "vendedor", active: true, password: "" });
    expect(result.ok).toBe(false);
  });
});

describe("contactos", () => {
  it("importa sin duplicar y explica las filas que no sirven", async () => {
    await signIn();
    await newContact("Ana (agenda)", { phone: "+525512345678", phoneKey: "525512345678", email: "ana@example.com" });
    const result = await contactActions.importContacts({
      offset: 1,
      rows: [
        { name: "Ana", phone: "+52 1 55 1234 5678", city: "Puebla", tags: "VIP; Mayorista" },
        { name: "Beto", phone: "55 8765 4321", company: "Tienda Beto" },
        { name: "Beto otra vez", phone: "5587654321" },
        { name: "Mal", phone: "12" },
      ],
    });
    expect(result).toMatchObject({
      ok: true,
      data: { created: 1, updated: 2, skipped: [{ row: 5, reason: "Teléfono no válido: 12" }] },
    });
    const all = await db.select().from(contacts).orderBy(contacts.name);
    expect(all.map((c) => [c.name, c.city])).toEqual([["Ana (agenda)", "Puebla"], ["Beto", null]]);
    expect(await db.select().from(companies)).toHaveLength(1);
    expect(await db.select().from(tags)).toHaveLength(2);
  });

  it("une dos fichas conservando chats, negocios y teléfono", async () => {
    await signIn();
    const keep = await newContact("Ana", { email: "ana@example.com" });
    const gone = await newContact("Ana WhatsApp", { phone: "+525512345678", phoneKey: "525512345678", waId: "5215512345678" });
    const [chat] = await db.insert(conversations).values({ contactId: gone.id }).returning();
    await db.insert(messages).values({ conversationId: chat!.id, direction: "in", body: "Hola", status: "recibido" });
    await db.insert(deals).values({ title: "Venta", contactId: gone.id, stageId: (await stageOf("abierta")).id });
    expect(await contactActions.mergeContacts({ id: keep.id, duplicateId: gone.id })).toMatchObject({ ok: true });
    const all = await db.select().from(contacts);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: keep.id, name: "Ana", phone: "+525512345678", waId: "5215512345678", email: "ana@example.com" });
    expect((await db.select().from(deals))[0]?.contactId).toBe(keep.id);
    expect((await db.select().from(conversations))[0]?.contactId).toBe(keep.id);
    expect(await db.select().from(messages)).toHaveLength(1);
  });
});

describe("ventas", () => {
  const item = { productId: "", description: "Molino", quantity: 3, unitPrice: 12000, discountPct: 10, taxRate: 16 };
  const today = new Date().toISOString().slice(0, 10);

  it("calcula la cotización en el servidor y numera sin repetir", async () => {
    await signIn();
    const contact = await newContact("Diego");
    const draft = { contactId: contact.id, issueDate: today, items: [item] };
    const results = await Promise.all([sales.saveQuote(draft), sales.saveQuote(draft), sales.saveQuote(draft)]);
    expect(results.every((r) => r.ok)).toBe(true);
    const rows = await db.select().from(quotes);
    expect(new Set(rows.map((q) => q.number)).size).toBe(3);
    expect(rows[0]).toMatchObject({ subtotal: 36000, discount: 3600, tax: 5184, total: 37584, currency: "MXN" });
  });

  it("el cliente solo puede responder una cotización enviada y vigente, una sola vez", async () => {
    const me = await signIn();
    await sales.saveQuote({ issueDate: today, items: [item] });
    const [draft] = await db.select().from(quotes);
    session.user = null;
    expect((await sales.respondQuote(draft!.publicToken, true)).ok).toBe(false);
    await db.update(quotes).set({ status: "enviada", validUntil: "2020-01-01" });
    expect((await sales.respondQuote(draft!.publicToken, true)).ok).toBe(false);
    await db.update(quotes).set({ validUntil: null });
    expect((await sales.respondQuote(draft!.publicToken, true)).ok).toBe(true);
    expect((await sales.respondQuote(draft!.publicToken, false)).ok).toBe(false);
    expect((await db.select().from(quotes))[0]).toMatchObject({ status: "aceptada" });
    expect((await db.select().from(tasks))[0]).toMatchObject({ assigneeId: me.id, priority: "alta" });
  });

  it("mover a ganado fecha el cierre, y reabrir lo borra", async () => {
    await signIn();
    const [open, won] = [await stageOf("abierta"), await stageOf("ganada")];
    const [deal] = await db.insert(deals).values({ title: "Venta", stageId: open.id, amount: 500 }).returning();
    await sales.moveDeal({ id: deal!.id, stageId: won.id });
    expect((await db.select().from(deals))[0]?.closedAt).toBeInstanceOf(Date);
    await sales.moveDeal({ id: deal!.id, stageId: open.id });
    expect((await db.select().from(deals))[0]?.closedAt).toBeNull();
    expect(await db.select().from(activities)).toHaveLength(2);
  });

  it("no deja borrar una etapa con negocios ni las de cierre", async () => {
    await signIn();
    const [open, won] = [await stageOf("abierta"), await stageOf("ganada")];
    await db.insert(deals).values({ title: "Venta", stageId: open.id });
    expect((await adjust.deleteStage({ id: open.id })).ok).toBe(false);
    expect((await adjust.deleteStage({ id: won.id })).ok).toBe(false);
  });
});

describe("reportes", () => {
  it("suma ventas, cierres, motivos y tiempo de respuesta", async () => {
    const me = await signIn();
    const [won, lost, open] = [await stageOf("ganada"), await stageOf("perdida"), await stageOf("abierta")];
    const contact = await newContact("Ana", { source: "WhatsApp" });
    const ago = (min: number) => new Date(Date.now() - min * 60_000);
    await db.insert(deals).values([
      { title: "A", stageId: won.id, amount: 1000, closedAt: ago(5), ownerId: me.id, contactId: contact.id },
      { title: "B", stageId: won.id, amount: 500.5, closedAt: ago(5), ownerId: me.id, contactId: contact.id },
      { title: "C", stageId: lost.id, amount: 300, closedAt: ago(5), ownerId: me.id, lostReason: "Precio" },
      { title: "D", stageId: open.id, amount: 200 },
    ]);
    const [chat] = await db.insert(conversations).values({ contactId: contact.id, lastDirection: "in" }).returning();
    const base = { conversationId: chat!.id, body: "x" };
    await db.insert(messages).values([
      { ...base, direction: "in", status: "recibido", createdAt: ago(100) },
      { ...base, direction: "out", status: "enviado", isAuto: true, createdAt: ago(99) },
      { ...base, direction: "in", status: "recibido", createdAt: ago(98) },
      { ...base, direction: "out", status: "enviado", userId: me.id, createdAt: ago(90) },
      { ...base, direction: "in", status: "recibido", createdAt: ago(2) },
    ]);
    for (const range of ["30", "90", "365"] as const) {
      const r = await report(range, "America/Mexico_City");
      expect(r).toMatchObject({ revenue: 1500.5, wonCount: 2, lostCount: 1, newContacts: 1, responseCount: 1 });
      expect(r.responseMinutes).toBeCloseTo(10, 1);
      expect(r.sales.reduce((n, s) => n + s.amount, 0)).toBe(1500.5);
      expect(r.chat.reduce((n, c) => n + c.in + c.out, 0)).toBe(5);
      expect(r.reasons).toMatchObject([{ reason: "Precio", n: 1, amount: 300 }]);
      expect(r.team).toMatchObject([{ name: "Laura Méndez", won: 2, lost: 1, messages: 1 }]);
    }
    expect((await report("365", "America/Mexico_City")).sales).toHaveLength(12);
    const home = await dashboard("America/Mexico_City", me.id);
    expect(home.months).toHaveLength(6);
    expect(home.months.at(-1)).toMatchObject({ amount: 1500.5, n: 2 });
    expect(home).toMatchObject({ waiting: 1, closedCount: 3 });
  });
});

describe("conexión con WhatsApp", () => {
  const credentials = { phoneNumberId: PHONE_ID, wabaId: "419561257915477", accessToken: "token-real", appSecret: "a".repeat(32) };
  const meta = (numberId = PHONE_ID) =>
    fakeGraph(({ path }) => {
      if (path.includes("/phone_numbers")) return { json: { data: [{ id: numberId }] } };
      if (path.includes("/subscribed_apps")) return { json: { success: true } };
      if (path.includes("/message_templates")) return { json: { data: [] } };
      return { json: { id: PHONE_ID, display_phone_number: "+52 55 1234 5678", verified_name: "Café" } };
    });

  it("comprueba con Meta, suscribe la app y guarda los secretos cifrados", async () => {
    await signIn();
    const graph = await meta();
    close = graph.close;
    expect(await adjust.connectWhatsApp(credentials)).toMatchObject({ ok: true });
    expect(graph.calls.some((c) => c.method === "POST" && c.path.endsWith("/419561257915477/subscribed_apps"))).toBe(true);
    const [s] = await db.select().from(settings);
    expect(s!.waAccessTokenEnc).not.toContain("token-real");
    expect(decrypt(s!.waAccessTokenEnc)).toBe("token-real");
    expect(s!.waDisplayPhone).toBe("+52 55 1234 5678");
  });

  it("no guarda nada si el número no es de esa cuenta", async () => {
    await signIn();
    const graph = await meta("999");
    close = graph.close;
    expect(await adjust.connectWhatsApp(credentials)).toMatchObject({ ok: false, fields: { wabaId: expect.any(String) } });
    expect((await db.select().from(settings))[0]!.waPhoneNumberId).toBeNull();
  });
});

describe("webhook", () => {
  const post = (body: string, signature: string) =>
    webhook.POST(new NextRequest(hookUrl, { method: "POST", body, headers: { "x-hub-signature-256": signature } }), hookCtx);

  it("rechaza avisos sin la firma de Meta y registra los válidos", async () => {
    await seedConnection();
    close = (await fakeGraph()).close;
    const body = JSON.stringify(inbound({ text: { body: "Hola" } }));
    expect((await post(body, "sha256=00")).status).toBe(401);
    expect(await db.select().from(messages)).toHaveLength(0);
    expect((await post(body, sign(body, APP_SECRET))).status).toBe(200);
    expect(await db.select().from(messages)).toHaveLength(1);
    expect((await db.select().from(webhookEvents))[0]).toMatchObject({ summary: "mensaje recibido", error: null });
  });

  it("responde al reto de verificación solo con el token correcto", async () => {
    await seedConnection();
    const get = (token: string) =>
      webhook.GET(new NextRequest(`${hookUrl}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`), hookCtx);
    expect(await (await get("verificar")).text()).toBe("42");
    expect((await get("otro")).status).toBe(403);
  });

  it("avisa cuando el mensaje se guardó pero Meta lo rechazó", async () => {
    await signIn();
    await seedConnection();
    close = (await fakeGraph(() => ({ status: 400, json: { error: { code: 131026, message: "undeliverable" } } }))).close;
    const contact = await newContact("Ana", { phone: "+525512345678", phoneKey: "525512345678" });
    const [chat] = await db.insert(conversations).values({ contactId: contact.id, lastInboundAt: new Date() }).returning();
    const result = await inbox.sendText({ conversationId: chat!.id, body: "Hola" });
    expect(result).toMatchObject({ ok: true, data: { failed: expect.stringContaining("No se pudo entregar") } });
    expect((await db.select().from(messages))[0]?.status).toBe("fallido");
  });
});
