import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { schema } from "@/db";
import * as send from "@/server/whatsapp/send";
import * as hook from "@/server/whatsapp/webhook";
import { asTenant, connectWhatsApp, db, fakeGraph, inbound, PHONE_ID, resetDb, status, wamid } from "./helpers";

const { contacts, conversations, deals, mediaFiles, messages, settings, users, waTemplates } = schema;
const sendMessage = asTenant(send.sendMessage);
const retryMessage = asTenant(send.retryMessage);
const afterReceive = asTenant(hook.afterReceive);
const processWebhook = asTenant(hook.processWebhook);
const simulateInbound = asTenant(hook.simulateInbound);
const one = async <T>(rows: Promise<T[]>) => (await rows)[0]!;
const configure = (patch: Partial<typeof settings.$inferInsert>) =>
  db.update(settings).set(patch).where(eq(settings.id, 1));

let close: (() => Promise<unknown>) | undefined;
beforeEach(resetDb);
afterEach(async () => {
  await close?.();
  close = undefined;
});

describe("mensajes entrantes", () => {
  it("crea contacto, conversación y mensaje, y no duplica si Meta repite el aviso", async () => {
    await connectWhatsApp();
    const payload = inbound({ text: { body: "Hola, ¿tienen envíos?" } });
    await processWebhook(payload);
    const second = await processWebhook(payload);
    expect(second.summary).toContain("repetido");

    const contact = await one(db.select().from(contacts));
    expect(contact).toMatchObject({ name: "Ana Pérez", phone: "+525512345678", waId: "5215512345678", source: "WhatsApp" });
    const conversation = await one(db.select().from(conversations));
    expect(conversation).toMatchObject({ unreadCount: 1, lastDirection: "in", lastPreview: "Hola, ¿tienen envíos?" });
    expect(await db.select().from(messages)).toHaveLength(1);
  });

  it("reconoce a un contacto guardado antes con otro formato de número", async () => {
    await db.insert(contacts).values({ name: "Ana (agenda)", phone: "+525512345678", phoneKey: "525512345678" });
    await processWebhook(inbound({ from: "5215512345678" }));
    const all = await db.select().from(contacts);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ name: "Ana (agenda)", waId: "5215512345678" });
  });

  it("dos mensajes simultáneos de un cliente nuevo crean una sola ficha", async () => {
    await Promise.all([processWebhook(inbound({})), processWebhook(inbound({})), processWebhook(inbound({}))]);
    expect(await db.select().from(contacts)).toHaveLength(1);
    expect((await one(db.select().from(conversations))).unreadCount).toBe(3);
  });

  it("acepta clientes que ocultan su número (BSUID) y completa el teléfono cuando aparece", async () => {
    await processWebhook(inbound({ from: undefined, from_user_id: "MX.123", username: "ana.p" }));
    expect(await one(db.select().from(contacts))).toMatchObject({ phone: null, waUserId: "MX.123", waUsername: "ana.p" });
    await processWebhook(inbound({ from: "5215512345678", from_user_id: "MX.123" }));
    const all = await db.select().from(contacts);
    expect(all).toHaveLength(1);
    expect(all[0]?.phone).toBe("+525512345678");
  });

  it("sigue al cliente cuando cambia de número o de identificador", async () => {
    await processWebhook(inbound({ from: "573001112233", from_user_id: "CO.1" }));
    await processWebhook(
      inbound({
        from: "573001112233",
        type: "system",
        text: undefined,
        system: { type: "user_changed_number", wa_id: "573009998877", user_id: "CO.2", previous_user_id: "CO.1" },
      }),
    );
    const all = await db.select().from(contacts);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ phone: "+573009998877", waUserId: "CO.2" });
    expect(await db.select().from(messages)).toHaveLength(1);
  });

  it("guarda respuestas de botones, ubicaciones y tipos desconocidos", async () => {
    await processWebhook(inbound({ type: "button", text: undefined, button: { text: "Sí, confirmo" } }));
    await processWebhook(
      inbound({ type: "interactive", text: undefined, interactive: { type: "list_reply", list_reply: { id: "a", title: "Plan anual" } } }),
    );
    await processWebhook(inbound({ type: "location", text: undefined, location: { latitude: 1, longitude: 2, name: "Tienda" } }));
    await processWebhook(inbound({ type: "algo_nuevo", text: undefined }));
    const rows = await db.select({ type: messages.type, body: messages.body }).from(messages);
    expect(rows).toEqual(
      expect.arrayContaining([
        { type: "button", body: "Sí, confirmo" },
        { type: "interactive", body: "Plan anual" },
        { type: "location", body: "Tienda" },
        { type: "unsupported", body: null },
      ]),
    );
  });

  it("aplica reacciones al mensaje original sin crear otro", async () => {
    const id = wamid();
    await processWebhook(inbound({ id }));
    await processWebhook(inbound({ type: "reaction", text: undefined, reaction: { message_id: id, emoji: "👍" } }));
    const all = await db.select().from(messages);
    expect(all).toHaveLength(1);
    expect(all[0]?.reaction).toBe("👍");
  });

  it("ignora avisos dirigidos a otro número de la misma cuenta", async () => {
    await connectWhatsApp();
    const payload = inbound({});
    payload.entry![0]!.changes![0]!.value!.metadata!.phone_number_id = "otro";
    expect((await processWebhook(payload)).summary).toContain("otro número");
    expect(await db.select().from(messages)).toHaveLength(0);
  });

  it("registra la baja del cliente y bloquea las plantillas", async () => {
    await processWebhook(inbound({ text: { body: "BAJA" } }));
    expect((await one(db.select().from(contacts))).optedOutAt).toBeInstanceOf(Date);
    const template = await one(
      db
        .insert(waTemplates)
        .values({ name: "promo", language: "es", category: "MARKETING", status: "APPROVED", components: [{ type: "BODY", text: "Hola" }] })
        .returning(),
    );
    const conversation = await one(db.select().from(conversations));
    await expect(
      sendMessage(conversation.id, { kind: "template", templateId: template.id, values: {} }, { userId: null }),
    ).rejects.toThrow(/no recibir más/);
  });
});

describe("automatizaciones", () => {
  it("reparte clientes nuevos por turnos y crea el negocio", async () => {
    await configure({ autoAssign: true, autoCreateDeal: true });
    const team = await db
      .insert(users)
      .values(["a", "b"].map((n) => ({ name: n, email: `${n}@x.co`, passwordHash: "x" })))
      .returning();
    await db.insert(users).values({ name: "jefe", email: "jefe@x.co", passwordHash: "x", role: "admin" });
    await processWebhook(inbound({ from: "573001112233", name: "Uno" }));
    await processWebhook(inbound({ from: "573001112244", name: "Dos" }));
    await processWebhook(inbound({ from: "573001112255", name: "Tres" }));
    const owners = (await db.select().from(contacts).orderBy(contacts.createdAt)).map((c) => c.ownerId);
    expect(new Set(owners.slice(0, 2))).toEqual(new Set(team.map((u) => u.id)));
    expect(owners[2]).toBe(owners[0]);
    expect((await db.select().from(deals)).map((d) => d.title).sort()).toEqual([
      "Consulta de Dos",
      "Consulta de Tres",
      "Consulta de Uno",
    ]);
  });

  it("saluda una sola vez a cada cliente nuevo", async () => {
    await configure({ welcomeEnabled: true, welcomeMessage: "¡Hola {nombre}!" });
    await simulateInbound({ phone: "+573001112233", name: "Luz Mora", body: "Buenas" });
    await simulateInbound({ phone: "+573001112233", name: "Luz Mora", body: "¿Precio?" });
    const out = await db.select().from(messages).where(eq(messages.direction, "out"));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ body: "¡Hola Luz!", isAuto: true, status: "simulado" });
    // La respuesta automática no marca la conversación como atendida.
    expect((await one(db.select().from(conversations))).unreadCount).toBe(2);
  });

  it("fuera de horario manda el mensaje de ausencia como máximo cada 12 horas", async () => {
    await configure({ awayEnabled: true, awayMessage: "Volvemos mañana", businessHours: {} });
    await simulateInbound({ phone: "+573001112233", body: "Hola" });
    await simulateInbound({ phone: "+573001112233", body: "¿Están?" });
    expect(await db.select().from(messages).where(eq(messages.direction, "out"))).toHaveLength(1);
  });
});

describe("envío", () => {
  async function conversationWith(msg: Parameters<typeof inbound>[0] = {}) {
    await connectWhatsApp();
    await processWebhook(inbound(msg));
    return one(db.select().from(conversations));
  }

  it("envía texto con el formato de Meta y sigue los estados sin retroceder", async () => {
    const id = wamid();
    const graph = await fakeGraph(() => ({ json: { messages: [{ id }] } }));
    close = graph.close;
    const conversation = await conversationWith();
    const sent = await sendMessage(conversation.id, { kind: "text", body: " ¡Claro que sí! " }, { userId: null });
    expect(sent).toMatchObject({ status: "enviado", waMessageId: id, body: "¡Claro que sí!" });
    expect(graph.calls[0]).toMatchObject({
      method: "POST",
      path: `/v25.0/${PHONE_ID}/messages`,
      auth: "Bearer token-de-prueba",
      body: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: "5215512345678",
        type: "text",
        text: { body: "¡Claro que sí!" },
        biz_opaque_callback_data: sent.id,
      },
    });
    const current = async () => (await one(db.select().from(messages).where(eq(messages.id, sent.id)))).status;
    await processWebhook(status({ id, status: "read" }));
    expect(await current()).toBe("leido");
    await processWebhook(status({ id, status: "delivered" }));
    await processWebhook(status({ id, status: "failed", errors: [{ code: 131026 }] }));
    expect(await current()).toBe("leido");
    expect((await one(db.select().from(conversations))).unreadCount).toBe(0);
  });

  it("usa el BSUID cuando el cliente no muestra su teléfono", async () => {
    const graph = await fakeGraph();
    close = graph.close;
    const conversation = await conversationWith({ from: undefined, from_user_id: "MX.777" });
    await sendMessage(conversation.id, { kind: "text", body: "Hola" }, { userId: null });
    expect(graph.calls[0]?.body).toMatchObject({ recipient: "MX.777" });
    expect(graph.calls[0]?.body).not.toHaveProperty("to");
  });

  it("no permite texto libre pasadas 24 horas, pero sí plantillas", async () => {
    const graph = await fakeGraph();
    close = graph.close;
    const conversation = await conversationWith();
    await db.update(conversations).set({ lastInboundAt: new Date(Date.now() - 25 * 3_600_000) });
    await expect(sendMessage(conversation.id, { kind: "text", body: "Hola" }, { userId: null })).rejects.toThrow(/24 horas/);
    const template = await one(
      db
        .insert(waTemplates)
        .values({ name: "seguimiento", language: "es_MX", category: "UTILITY", status: "APPROVED", components: [{ type: "BODY", text: "Hola {{1}}" }] })
        .returning(),
    );
    await expect(
      sendMessage(conversation.id, { kind: "template", templateId: template.id, values: {} }, { userId: null }),
    ).rejects.toThrow(/Completa/);
    const sent = await sendMessage(
      conversation.id,
      { kind: "template", templateId: template.id, values: { "body.1": "Ana" } },
      { userId: null },
    );
    expect(sent).toMatchObject({ status: "enviado", body: "Hola Ana" });
    expect(graph.calls[0]?.body).toMatchObject({
      type: "template",
      template: {
        name: "seguimiento",
        language: { code: "es_MX" },
        components: [{ type: "body", parameters: [{ type: "text", text: "Ana" }] }],
      },
    });
  });

  it("explica el error de Meta y permite reintentar", async () => {
    let fail = true;
    const graph = await fakeGraph(() =>
      fail ? { status: 400, json: { error: { code: 190, message: "Error validating access token" } } } : undefined,
    );
    close = graph.close;
    const conversation = await conversationWith();
    const sent = await sendMessage(conversation.id, { kind: "text", body: "Hola" }, { userId: null });
    expect(sent.status).toBe("fallido");
    expect(sent.errorMessage).toMatch(/token de acceso venció/);
    fail = false;
    expect(await retryMessage(sent.id)).toMatchObject({ status: "enviado", errorMessage: null });
    await expect(retryMessage(sent.id)).rejects.toThrow(/no necesita/);
  });

  it("sube el archivo a Meta y lo envía con su nombre", async () => {
    const graph = await fakeGraph((c) => (c.path.endsWith("/media") ? { json: { id: "media-9" } } : undefined));
    close = graph.close;
    const conversation = await conversationWith();
    const file = new File(["%PDF-1.4"], "catálogo.pdf", { type: "application/pdf" });
    const sent = await sendMessage(conversation.id, { kind: "media", file, caption: "Aquí va" }, { userId: null });
    expect(sent).toMatchObject({ status: "enviado", type: "document" });
    expect(graph.calls[1]?.body).toMatchObject({
      type: "document",
      document: { id: "media-9", caption: "Aquí va", filename: "catálogo.pdf" },
    });
  });

  it("descarga y conserva los archivos que manda el cliente", async () => {
    const graph = await fakeGraph((c) =>
      c.path.includes("/archivo-real")
        ? { raw: Buffer.from([1, 2, 3, 255]), type: "image/jpeg" }
        : { json: { url: `${process.env.WHATSAPP_GRAPH_URL}/archivo-real`, mime_type: "image/jpeg" } },
    );
    close = graph.close;
    await connectWhatsApp();
    const outcome = await processWebhook(
      inbound({ type: "image", text: undefined, image: { id: "m1", mime_type: "image/jpeg", caption: "Mi recibo" } }),
    );
    await afterReceive(outcome.received);
    const media = await one(db.select().from(mediaFiles));
    expect(media).toMatchObject({ status: "listo", size: 4 });
    expect([...media.data!]).toEqual([1, 2, 3, 255]);
  });

  it("sin conexión guarda el mensaje como simulado y no llama a Meta", async () => {
    const graph = await fakeGraph();
    close = graph.close;
    await simulateInbound({ phone: "+573001112233", name: "Luz", body: "Hola" });
    const conversation = await one(db.select().from(conversations));
    const sent = await sendMessage(conversation.id, { kind: "text", body: "Hola" }, { userId: null });
    expect(sent).toMatchObject({ status: "simulado", isSimulated: true });
    expect(graph.calls).toHaveLength(0);
  });
});
