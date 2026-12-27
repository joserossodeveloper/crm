import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { platformDb, runInTenant, schema, tenantDb } from "@/db";
import { migrateAll, migrateTenant } from "@/db/migrate";
import { type Tenant, tenants, tenantSlugs } from "@/db/platform";
import { encrypt } from "@/lib/crypto";
import type { InboundMessage, StatusUpdate, WebhookPayload } from "@/lib/whatsapp/payload";
import { ensureStages, loadSettings } from "@/server/settings";

export const PHONE_ID = "106540352242922";
export const APP_SECRET = "clave-de-app-de-prueba";

/** Empresa propia de cada archivo de pruebas: pueden correr a la vez sobre la misma base. */
export const TENANT: Tenant = { id: randomUUID(), slug: `prueba-${randomUUID().slice(0, 8)}`, name: "Empresa de prueba", status: "activa" };
export const db = tenantDb(TENANT.id);

/** Ejecuta una función interna como si la llamara la empresa de prueba. */
export const asTenant =
  <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
  (...args: A): Promise<R> =>
    runInTenant(TENANT, () => fn(...args));

export async function addTenant(tenant: Tenant) {
  await migrateTenant(tenant.id);
  await platformDb.insert(tenants).values(tenant).onConflictDoNothing();
  await platformDb.insert(tenantSlugs).values({ slug: tenant.slug, tenantId: tenant.id }).onConflictDoNothing();
}

let ready: Promise<void> | undefined;
export async function resetDb() {
  await (ready ??= migrateAll().then(() => addTenant(TENANT)));
  for (const table of [
    schema.webhookEvents,
    schema.messages,
    schema.mediaFiles,
    schema.conversations,
    schema.quotes,
    schema.tasks,
    schema.activities,
    schema.deals,
    schema.contacts,
    schema.companies,
    schema.waTemplates,
    schema.pipelineStages,
    schema.users,
    schema.settings,
  ]) {
    await db.delete(table);
  }
  await runInTenant(TENANT, async () => {
    await loadSettings();
    await ensureStages();
  });
}

export async function connectWhatsApp() {
  await db
    .update(schema.settings)
    .set({
      waPhoneNumberId: PHONE_ID,
      waWabaId: "419561257915477",
      waAccessTokenEnc: encrypt("token-de-prueba"),
      waAppSecretEnc: encrypt(APP_SECRET),
      waVerifyToken: "verificar",
    })
    .where(eq(schema.settings.id, 1));
}

let sequence = 0;
export const wamid = () => `wamid.PRUEBA${++sequence}`;
export const unix = (d = new Date()) => String(Math.floor(d.getTime() / 1000));

type Inbound = Partial<InboundMessage> & { name?: string; username?: string };

export function inbound({ name = "Ana Pérez", username, ...msg }: Inbound): WebhookPayload {
  const from = "from" in msg ? msg.from : "5215512345678";
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "419561257915477",
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: PHONE_ID, display_phone_number: "15550783881" },
              contacts: [{ wa_id: from, user_id: msg.from_user_id, profile: { name, username } }],
              messages: [{ id: wamid(), timestamp: unix(), type: "text", text: { body: "Hola" }, ...msg, from }],
            },
          },
        ],
      },
    ],
  };
}

export function status(update: Partial<StatusUpdate> & { status: string }): WebhookPayload {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: { metadata: { phone_number_id: PHONE_ID }, statuses: [{ id: "x", timestamp: unix(), ...update }] },
          },
        ],
      },
    ],
  };
}

export type GraphCall = { method: string; path: string; auth: string | undefined; body: unknown };
type Reply = { status?: number; json?: unknown; raw?: Buffer; type?: string };

/** Servidor local que imita la API de Meta y anota cada llamada. */
export async function fakeGraph(respond: (call: GraphCall) => Reply | undefined = () => undefined) {
  const calls: GraphCall[] = [];
  const read = async (req: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString("latin1");
  };
  const server = createServer(async (req, res) => {
    const text = await read(req);
    let body: unknown = text;
    if (req.headers["content-type"]?.includes("json")) body = JSON.parse(Buffer.from(text, "latin1").toString("utf8"));
    const call = { method: req.method!, path: req.url!, auth: req.headers.authorization, body };
    calls.push(call);
    const reply = respond(call) ?? { json: { messages: [{ id: wamid() }] } };
    res.writeHead(reply.status ?? 200, { "Content-Type": reply.type ?? "application/json" });
    res.end(reply.raw ?? JSON.stringify(reply.json));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.WHATSAPP_GRAPH_URL = url;
  return { url, calls, close: () => new Promise((done) => server.close(done)) };
}
