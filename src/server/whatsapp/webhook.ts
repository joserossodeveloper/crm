import "server-only";
import { and, asc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import {
  activities,
  contacts,
  conversations,
  deals,
  mediaFiles,
  messages,
  pipelineStages,
  waTemplates,
  webhookEvents,
  type Message,
  type Settings,
} from "@/db/schema";
import { explainError } from "@/lib/whatsapp/errors";
import {
  readContent,
  type ChangeValue,
  type InboundContact,
  type InboundMessage,
  type StatusUpdate,
  type WebhookPayload,
} from "@/lib/whatsapp/payload";
import { insideBusinessHours, isOptOut, preview } from "@/lib/whatsapp/rules";
import { loadSettings } from "../settings";
import { clientFrom, readConfig } from "./config";
import { ensureConversation, nextAssignee, resolveContact, updateIdentity } from "./contacts";
import { sendMessage } from "./send";

type Received = { conversationId: string; isNew: boolean; mediaId: string | null };
export type WebhookOutcome = { summary: string; errors: string[]; received: Received[] };

/** Procesa un aviso de Meta. Es seguro recibir el mismo aviso varias veces: no duplica nada. */
export async function processWebhook(
  payload: WebhookPayload,
  { simulated = false } = {},
): Promise<WebhookOutcome> {
  const settings = await loadSettings();
  const ownNumber = readConfig(settings).phoneNumberId;
  const received: Received[] = [];
  const errors: string[] = [];
  const counts: Record<string, number> = {};
  const count = (what: string) => (counts[what] = (counts[what] ?? 0) + 1);
  const attempt = async (what: string, fn: () => Promise<string | void>) => {
    try {
      count((await fn()) ?? what);
    } catch (err) {
      console.error(`[whatsapp] ${what}`, err);
      errors.push(`${what}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  for (const change of payload.entry?.flatMap((e) => e.changes ?? []) ?? []) {
    const value = change.value ?? {};
    if (change.field === "messages") {
      const target = value.metadata?.phone_number_id;
      if (!simulated && ownNumber && target && target !== ownNumber) {
        count("aviso de otro número (ignorado)");
        continue;
      }
      for (const msg of value.messages ?? []) {
        await attempt("mensaje recibido", async () => {
          const result = await handleMessage(msg, matchContact(msg, value.contacts), settings, simulated);
          if (typeof result === "string") return result;
          received.push(result);
        });
      }
      for (const status of value.statuses ?? []) await attempt("estado", () => handleStatus(status));
    } else if (change.field === "message_template_status_update" || change.field === "template_category_update") {
      await attempt("plantilla", () => handleTemplate(value));
    } else {
      count(`${change.field ?? "aviso"} (ignorado)`);
    }
  }
  const summary = Object.entries(counts).map(([what, n]) => (n > 1 ? `${what} ×${n}` : what)).join(", ");
  return { summary: summary || "sin contenido", errors, received };
}

function matchContact(msg: InboundMessage, list: InboundContact[] = []): InboundContact | undefined {
  return (
    list.find((c) => (msg.from_user_id && c.user_id === msg.from_user_id) || (msg.from && c.wa_id === msg.from)) ??
    list[0]
  );
}

async function handleMessage(
  msg: InboundMessage,
  profile: InboundContact | undefined,
  settings: Settings,
  simulated: boolean,
): Promise<Received | string> {
  if (msg.group_id) return "mensaje de grupo (ignorado)";
  if (msg.type === "system") return handleSystem(msg);
  if (msg.type === "reaction") return handleReaction(msg);

  return db.transaction(async (tx) => {
    const [duplicate] = await tx.select({ id: messages.id }).from(messages).where(eq(messages.waMessageId, msg.id));
    if (duplicate) return "mensaje repetido (ignorado)";

    const resolved = await resolveContact(
      tx,
      {
        waId: msg.from ?? profile?.wa_id,
        userId: msg.from_user_id ?? profile?.user_id,
        username: profile?.profile?.username,
        name: profile?.profile?.name,
      },
      { source: msg.referral ? "Anuncio" : "WhatsApp" },
    );
    if (!resolved) throw new Error("El mensaje no identifica al cliente.");
    const { contact } = resolved;
    const { conversation, isNew } = await ensureConversation(tx, contact);

    const content = readContent(msg);
    let mediaId: string | null = null;
    if (content.media) {
      const [media] = await tx
        .insert(mediaFiles)
        .values({
          waMediaId: content.media.id,
          mime: content.media.mime_type.split(";")[0]!,
          filename: content.media.filename ?? null,
        })
        .returning({ id: mediaFiles.id });
      mediaId = media!.id;
    }
    const [target] = msg.context?.id
      ? await tx.select({ id: messages.id }).from(messages).where(eq(messages.waMessageId, msg.context.id))
      : [];
    const sentAt = new Date(Number(msg.timestamp) * 1000);
    const createdAt = Number.isNaN(sentAt.getTime()) || sentAt > new Date() ? new Date() : sentAt;

    const [saved] = await tx
      .insert(messages)
      .values({
        conversationId: conversation.id,
        direction: "in",
        type: content.type,
        body: content.body,
        payload: msg.referral ? { ...content.payload, referral: msg.referral } : content.payload,
        mediaId,
        waMessageId: msg.id,
        replyToId: target?.id ?? null,
        status: "recibido",
        isSimulated: simulated,
        createdAt,
      })
      .onConflictDoNothing()
      .returning({ id: messages.id });
    if (!saved) return "mensaje repetido (ignorado)";

    let assigneeId = conversation.assigneeId ?? contact.ownerId;
    if (!assigneeId && settings.autoAssign) {
      assigneeId = await nextAssignee(tx);
      if (assigneeId) await tx.update(contacts).set({ ownerId: assigneeId }).where(eq(contacts.id, contact.id));
    }
    // Un aviso atrasado no debe tapar un mensaje más reciente.
    const at = createdAt.toISOString();
    const newer = sql`${conversations.lastMessageAt} > ${at}::timestamptz and ${conversations.lastPreview} is not null`;
    await tx
      .update(conversations)
      .set({
        status: "abierta",
        assigneeId,
        unreadCount: sql`${conversations.unreadCount} + 1`,
        lastInboundAt: sql`greatest(coalesce(${conversations.lastInboundAt}, ${at}::timestamptz), ${at}::timestamptz)`,
        lastPreview: sql`case when ${newer} then ${conversations.lastPreview} else ${preview(content.type, content.body)} end`,
        lastDirection: sql`case when ${newer} then ${conversations.lastDirection} else 'in' end`,
        lastMessageAt: sql`case when ${newer} then ${conversations.lastMessageAt} else ${at}::timestamptz end`,
      })
      .where(eq(conversations.id, conversation.id));

    if (isOptOut(content.body)) {
      await tx
        .update(contacts)
        .set({ optedOutAt: new Date(), marketingOptIn: false })
        .where(eq(contacts.id, contact.id));
      await tx.insert(activities).values({
        kind: "sistema",
        body: "Pidió no recibir más mensajes por WhatsApp.",
        contactId: contact.id,
      });
    }
    if (resolved.isNew) await onNewContact(tx, contact.id, contact.name, assigneeId, settings);
    return { conversationId: conversation.id, isNew, mediaId };
  });
}

async function onNewContact(tx: Db, contactId: string, name: string, ownerId: string | null, settings: Settings) {
  await tx.insert(activities).values({ kind: "sistema", body: "Llegó por WhatsApp.", contactId });
  if (!settings.autoCreateDeal) return;
  const [stage] = await tx
    .select({ id: pipelineStages.id })
    .from(pipelineStages)
    .where(eq(pipelineStages.kind, "abierta"))
    .orderBy(asc(pipelineStages.position))
    .limit(1);
  if (stage) await tx.insert(deals).values({ title: `Consulta de ${name}`, contactId, stageId: stage.id, ownerId });
}

async function handleReaction(msg: InboundMessage): Promise<string> {
  if (!msg.reaction) return "reacción vacía (ignorada)";
  await db
    .update(messages)
    .set({ reaction: msg.reaction.emoji || null })
    .where(eq(messages.waMessageId, msg.reaction.message_id));
  return "reacción";
}

async function handleSystem(msg: InboundMessage): Promise<string> {
  const s = msg.system;
  if (s?.type !== "user_changed_number" && s?.type !== "user_changed_user_id") return "aviso del sistema (ignorado)";
  const contact = await db.transaction(async (tx) => {
    const updated = await updateIdentity(
      tx,
      { waId: msg.from, userId: s.previous_user_id ?? msg.from_user_id },
      { waId: s.wa_id, userId: s.user_id },
    );
    if (updated) {
      await tx.insert(activities).values({
        kind: "sistema",
        body: s.type === "user_changed_number" ? "Cambió su número de WhatsApp." : "WhatsApp actualizó su identificador.",
        contactId: updated.id,
      });
    }
    return updated;
  });
  return contact ? "cambio de número" : "cambio de número de un contacto desconocido (ignorado)";
}

const STATUS: Record<string, Message["status"]> = {
  sent: "enviado",
  delivered: "entregado",
  read: "leido",
  played: "leido",
  failed: "fallido",
};
/** Desde qué estados se puede avanzar: los avisos llegan en desorden y nunca deben retroceder. */
const CAN_FOLLOW: Record<string, Message["status"][]> = {
  enviado: ["pendiente"],
  entregado: ["pendiente", "enviado", "fallido"],
  leido: ["pendiente", "enviado", "entregado", "fallido"],
  fallido: ["pendiente", "enviado"],
};
const SUMMARY: Record<string, string> = {
  enviado: "mensaje enviado",
  entregado: "mensaje entregado",
  leido: "mensaje leído",
  fallido: "envío fallido",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handleStatus(update: StatusUpdate): Promise<string> {
  const status = STATUS[update.status];
  if (!status) return `estado "${update.status}" (ignorado)`;
  const tracking = update.biz_opaque_callback_data;
  const isTarget =
    tracking && UUID.test(tracking)
      ? or(eq(messages.waMessageId, update.id), eq(messages.id, tracking))
      : eq(messages.waMessageId, update.id);
  const error = status === "fallido" ? update.errors?.[0] : undefined;
  const changed = await db
    .update(messages)
    .set({
      status,
      waMessageId: update.id,
      errorCode: error?.code ?? null,
      errorMessage: status === "fallido" ? explainError(error) : null,
    })
    .where(and(isTarget, inArray(messages.status, CAN_FOLLOW[status]!)))
    .returning({ id: messages.id });
  return changed.length ? SUMMARY[status]! : "estado sin cambios";
}

async function handleTemplate(value: ChangeValue): Promise<string> {
  const byId = value.message_template_id ? eq(waTemplates.waTemplateId, String(value.message_template_id)) : undefined;
  const byName =
    value.message_template_name && value.message_template_language
      ? and(eq(waTemplates.name, value.message_template_name), eq(waTemplates.language, value.message_template_language))
      : undefined;
  const target = or(byId, byName);
  if (!target) return "plantilla sin identificar (ignorada)";
  const patch = value.new_category
    ? { category: value.new_category }
    : value.event
      ? {
          // "REINSTATED" significa que una plantilla pausada volvió a estar disponible.
          status: value.event === "REINSTATED" ? "APPROVED" : value.event,
          rejectedReason: value.reason && value.reason !== "NONE" ? value.reason : null,
        }
      : null;
  if (!patch) return "plantilla sin cambios";
  await db.update(waTemplates).set(patch).where(target);
  return "plantilla actualizada";
}

/* ---------------- Trabajo posterior: archivos y respuestas automáticas ---------------- */

export async function afterReceive(received: Received[], { reply = true } = {}) {
  for (const item of received) {
    if (item.mediaId) await fetchMedia(item.mediaId);
  }
  if (!reply) return;
  // Varios mensajes seguidos del mismo cliente generan una sola respuesta automática.
  const byConversation = new Map<string, boolean>();
  for (const r of received) byConversation.set(r.conversationId, (byConversation.get(r.conversationId) ?? false) || r.isNew);
  for (const [conversationId, isNew] of byConversation) {
    await autoReply(conversationId, isNew).catch((err) => console.error("[whatsapp] respuesta automática", err));
  }
}

const AWAY_EVERY_MS = 12 * 60 * 60 * 1000;

async function autoReply(conversationId: string, isNew: boolean) {
  const s = await loadSettings();
  const away = s.awayEnabled && s.awayMessage && !insideBusinessHours(s.businessHours, s.timezone);
  const body = away ? s.awayMessage : isNew && s.welcomeEnabled ? s.welcomeMessage : null;
  if (!body) return;
  // Reserva el turno de forma atómica para no responder dos veces.
  const limit = new Date(Date.now() - AWAY_EVERY_MS).toISOString();
  const [claimed] = await db
    .update(conversations)
    .set({ lastAutoReplyAt: new Date() })
    .where(
      and(
        eq(conversations.id, conversationId),
        sql`(${conversations.lastAutoReplyAt} is null or ${conversations.lastAutoReplyAt} < ${limit}::timestamptz)`,
      ),
    )
    .returning({ contactId: conversations.contactId });
  if (!claimed) return;
  const [contact] = await db
    .select({ name: contacts.name, optedOutAt: contacts.optedOutAt })
    .from(contacts)
    .where(eq(contacts.id, claimed.contactId));
  if (!contact || contact.optedOutAt) return;
  await sendMessage(
    conversationId,
    { kind: "text", body: body.replaceAll("{nombre}", contact.name.split(" ")[0] ?? "") },
    { userId: null, isAuto: true },
  );
}

const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

/** Copia el archivo a la base de datos: Meta solo lo conserva unos días. */
export async function fetchMedia(mediaId: string): Promise<boolean> {
  const [media] = await db.select().from(mediaFiles).where(eq(mediaFiles.id, mediaId));
  if (!media?.waMediaId) return false;
  if (media.data) return true;
  const client = clientFrom(readConfig(await loadSettings()));
  if (!client) return false;
  try {
    const file = await client.downloadMedia(media.waMediaId);
    if (file.data.length > MAX_MEDIA_BYTES) throw new Error("El archivo es demasiado grande para guardarlo.");
    await db
      .update(mediaFiles)
      .set({ data: file.data, size: file.data.length, status: "listo", error: null })
      .where(eq(mediaFiles.id, mediaId));
    return true;
  } catch (err) {
    const error = err instanceof Error ? err.message : "No se pudo descargar.";
    await db.update(mediaFiles).set({ status: "error", error }).where(eq(mediaFiles.id, mediaId));
    return false;
  }
}

/* ---------------- Registro de avisos ---------------- */

const KEEP_DAYS = 14;

export async function recordAndProcess(payload: WebhookPayload): Promise<WebhookOutcome> {
  const [event] = await db.insert(webhookEvents).values({ payload }).returning({ id: webhookEvents.id });
  return processEvent(event!.id, payload);
}

export async function processEvent(eventId: string, payload: WebhookPayload): Promise<WebhookOutcome> {
  const outcome = await processWebhook(payload);
  await db
    .update(webhookEvents)
    .set({ processedAt: new Date(), summary: outcome.summary, error: outcome.errors.join("\n") || null })
    .where(eq(webhookEvents.id, eventId));
  return outcome;
}

export async function pruneEvents() {
  await db.delete(webhookEvents).where(lt(webhookEvents.receivedAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)));
}

/* ---------------- Simulador ---------------- */

/** Fabrica un aviso idéntico al de Meta para probar el CRM sin conectar WhatsApp. */
export async function simulateInbound(input: { phone: string; name?: string; body: string }) {
  const waId = input.phone.replace(/\D/g, "");
  const outcome = await processWebhook(
    {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "simulado",
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "simulado" },
                contacts: [{ wa_id: waId, profile: { name: input.name } }],
                messages: [
                  {
                    from: waId,
                    id: `simulado.${crypto.randomUUID()}`,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: "text",
                    text: { body: input.body },
                  },
                ],
              },
            },
          ],
        },
      ],
    },
    { simulated: true },
  );
  await afterReceive(outcome.received);
  return outcome;
}
