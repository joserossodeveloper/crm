import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  contacts,
  conversations,
  mediaFiles,
  messages,
  waTemplates,
  type Contact,
  type Message,
} from "@/db/schema";
import { phoneKey } from "@/lib/phone";
import type { Recipient } from "@/lib/whatsapp/client";
import { WhatsAppError } from "@/lib/whatsapp/errors";
import { checkMedia, preview, windowOpen } from "@/lib/whatsapp/rules";
import { renderTemplate, templateComponents, templateFields, unsupportedReason } from "@/lib/whatsapp/templates";
import { UserError } from "../action";
import { loadSettings } from "../settings";
import { clientFrom, isConnected, readConfig } from "./config";
import { ensureConversation } from "./contacts";

export type Outgoing =
  | { kind: "text"; body: string }
  | { kind: "template"; templateId: string; values: Record<string, string> }
  | { kind: "media"; file: File; caption?: string };

type SendOptions = { userId: string | null; replyToId?: string | null; isAuto?: boolean };

function recipientOf(contact: Contact): Recipient {
  const digits = contact.waId ?? contact.phone?.replace(/\D/g, "");
  if (digits) return { to: digits };
  if (contact.waUserId) return { recipient: contact.waUserId };
  throw new UserError("Este contacto no tiene teléfono ni usuario de WhatsApp.");
}

async function loadConversation(conversationId: string) {
  const [row] = await db
    .select({ conversation: conversations, contact: contacts })
    .from(conversations)
    .innerJoin(contacts, eq(contacts.id, conversations.contactId))
    .where(eq(conversations.id, conversationId));
  if (!row) throw new UserError("La conversación ya no existe.");
  return row;
}

async function prepare(contact: Contact, out: Outgoing): Promise<Partial<typeof messages.$inferInsert> & { type: string }> {
  if (out.kind === "text") {
    const body = out.body.trim();
    if (!body) throw new UserError("Escribe un mensaje.");
    if (body.length > 4096) throw new UserError("El mensaje supera el máximo de 4096 caracteres de WhatsApp.");
    return { type: "text", body };
  }
  if (out.kind === "template") {
    const [template] = await db.select().from(waTemplates).where(eq(waTemplates.id, out.templateId));
    if (!template) throw new UserError("La plantilla ya no existe.");
    if (template.status !== "APPROVED") throw new UserError("Meta todavía no aprobó esta plantilla.");
    if (contact.optedOutAt) {
      throw new UserError("Este cliente pidió no recibir más mensajes. Solo puedes responderle si vuelve a escribirte.");
    }
    const reason = unsupportedReason(template);
    if (reason) throw new UserError(reason);
    if (templateFields(template).some((f) => !out.values[f.key]?.trim())) {
      throw new UserError("Completa todos los datos de la plantilla.");
    }
    return {
      type: "template",
      body: renderTemplate(template, out.values),
      templateName: template.name,
      payload: {
        name: template.name,
        language: { code: template.language },
        components: templateComponents(template, out.values),
      },
    };
  }
  const check = checkMedia(out.file.type, out.file.size);
  if ("error" in check) throw new UserError(check.error);
  const [media] = await db
    .insert(mediaFiles)
    .values({
      mime: out.file.type.split(";")[0]!,
      filename: out.file.name,
      size: out.file.size,
      status: "listo",
      data: Buffer.from(await out.file.arrayBuffer()),
    })
    .returning({ id: mediaFiles.id });
  return { type: check.type, body: out.caption?.trim().slice(0, 1024) || null, mediaId: media!.id };
}

/** Guarda el mensaje en el historial y lo envía. Devuelve el mensaje con su estado final. */
export async function sendMessage(conversationId: string, out: Outgoing, options: SendOptions): Promise<Message> {
  const { conversation, contact } = await loadConversation(conversationId);
  const connected = isConnected(readConfig(await loadSettings()));
  recipientOf(contact);
  if (out.kind !== "template" && !windowOpen(conversation.lastInboundAt)) {
    throw new UserError(
      "Pasaron más de 24 horas desde el último mensaje del cliente. Envía una plantilla para retomar la conversación.",
    );
  }
  const content = await prepare(contact, out);

  const message = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(messages)
      .values({
        ...content,
        conversationId,
        direction: "out",
        status: connected ? "pendiente" : "simulado",
        isSimulated: !connected,
        isAuto: options.isAuto ?? false,
        userId: options.userId,
        replyToId: options.replyToId ?? null,
      })
      .returning();
    await tx
      .update(conversations)
      .set({
        lastMessageAt: row!.createdAt,
        lastDirection: "out",
        lastPreview: preview(row!.type, row!.body),
        ...(options.isAuto
          ? { lastAutoReplyAt: new Date() }
          : { unreadCount: 0, status: "abierta", assigneeId: conversation.assigneeId ?? options.userId }),
      })
      .where(eq(conversations.id, conversationId));
    if (!options.isAuto && contact.stage === "nuevo") {
      await tx.update(contacts).set({ stage: "contactado" }).where(eq(contacts.id, contact.id));
    }
    return row!;
  });
  return connected ? dispatch(message, contact) : message;
}

/** Entrega a WhatsApp un mensaje ya guardado. También sirve para reintentar uno fallido. */
async function dispatch(message: Message, contact: Contact): Promise<Message> {
  const client = clientFrom(readConfig(await loadSettings()));
  if (!client) throw new UserError("WhatsApp no está conectado.");
  const finish = async (patch: Partial<Message>) => {
    // Si el aviso de "entregado" llegó antes que esta respuesta, no se retrocede el estado.
    const [updated] = await db
      .update(messages)
      .set(patch)
      .where(and(eq(messages.id, message.id), eq(messages.status, "pendiente")))
      .returning();
    if (updated) return updated;
    const { status: _status, ...rest } = patch;
    const [current] = Object.keys(rest).length
      ? await db.update(messages).set(rest).where(eq(messages.id, message.id)).returning()
      : await db.select().from(messages).where(eq(messages.id, message.id));
    return current!;
  };

  try {
    const content = await buildContent(message, client);
    let replyTo: string | undefined;
    if (message.replyToId) {
      const [target] = await db
        .select({ wa: messages.waMessageId })
        .from(messages)
        .where(eq(messages.id, message.replyToId));
      replyTo = target?.wa ?? undefined;
    }
    const sent = await client.send(recipientOf(contact), content, { replyTo, trackingId: message.id });
    await learnIdentity(contact, sent);
    return await finish({ status: "enviado", waMessageId: sent.id, errorCode: null, errorMessage: null });
  } catch (err) {
    if (!(err instanceof WhatsAppError)) console.error("[whatsapp] envío", err);
    return finish({
      status: "fallido",
      errorCode: err instanceof WhatsAppError ? (err.code ?? null) : null,
      errorMessage: err instanceof WhatsAppError || err instanceof UserError ? err.message : "No se pudo enviar el mensaje.",
    });
  }
}

async function buildContent(message: Message, client: NonNullable<ReturnType<typeof clientFrom>>) {
  if (message.type === "text") return { type: "text", text: { body: message.body, preview_url: true } };
  if (message.type === "template") return { type: "template", template: message.payload };
  const [media] = message.mediaId ? await db.select().from(mediaFiles).where(eq(mediaFiles.id, message.mediaId)) : [];
  if (!media?.data) throw new WhatsAppError("El archivo ya no está disponible.");
  const waId = await client.uploadMedia(new Blob([new Uint8Array(media.data)], { type: media.mime }), media.filename ?? "archivo");
  await db.update(mediaFiles).set({ waMediaId: waId }).where(eq(mediaFiles.id, media.id));
  return {
    type: message.type,
    [message.type]: {
      id: waId,
      ...(message.body && message.type !== "audio" && { caption: message.body }),
      ...(message.type === "document" && { filename: media.filename ?? "archivo" }),
    },
  };
}

/** Guarda el wa_id o BSUID que confirma WhatsApp, si la ficha no lo tenía. */
async function learnIdentity(contact: Contact, sent: { waId?: string; userId?: string }) {
  const patch: Partial<Contact> = {};
  if (sent.waId && !contact.waId && phoneKey(sent.waId) === contact.phoneKey) patch.waId = sent.waId;
  if (sent.userId && !contact.waUserId) {
    const [taken] = await db.select({ id: contacts.id }).from(contacts).where(eq(contacts.waUserId, sent.userId));
    if (!taken) patch.waUserId = sent.userId;
  }
  if (Object.keys(patch).length) await db.update(contacts).set(patch).where(eq(contacts.id, contact.id));
}

export async function retryMessage(messageId: string): Promise<Message> {
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!message || message.direction !== "out") throw new UserError("El mensaje ya no existe.");
  if (message.status !== "fallido") throw new UserError("Este mensaje no necesita reenviarse.");
  const { conversation, contact } = await loadConversation(message.conversationId);
  if (message.type !== "template" && !windowOpen(conversation.lastInboundAt)) {
    throw new UserError("Ya pasaron más de 24 horas. Envía una plantilla para retomar la conversación.");
  }
  // El cambio condicionado evita un doble envío si dos personas reintentan a la vez.
  const [pending] = await db
    .update(messages)
    .set({ status: "pendiente", errorCode: null, errorMessage: null, waMessageId: null })
    .where(and(eq(messages.id, messageId), eq(messages.status, "fallido")))
    .returning();
  if (!pending) throw new UserError("Otra persona ya está reenviando este mensaje.");
  return dispatch(pending, contact);
}

export async function addInternalNote(conversationId: string, body: string, userId: string) {
  const { contact } = await loadConversation(conversationId);
  await db.transaction(async (tx) => {
    await tx.insert(messages).values({ conversationId, direction: "nota", type: "text", body, status: "recibido", userId });
    await tx.insert(activities).values({ kind: "nota", body, contactId: contact.id, userId });
  });
}

export async function openConversation(contactId: string): Promise<string> {
  const [contact] = await db.select().from(contacts).where(eq(contacts.id, contactId));
  if (!contact) throw new UserError("El contacto ya no existe.");
  recipientOf(contact);
  return (await ensureConversation(db, contact)).conversation.id;
}
