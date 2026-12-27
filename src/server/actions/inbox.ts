"use server";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { activities, contacts, conversations, messages, quotes } from "@/db/schema";
import * as f from "@/lib/fields";
import { money } from "@/lib/format";
import { normalizePhone } from "@/lib/phone";
import { windowOpen } from "@/lib/whatsapp/rules";
import { action, UserError } from "../action";
import { loadSettings } from "../settings";
import { tenantUrl } from "../url";
import { clientFrom, isConnected, readConfig } from "../whatsapp/config";
import { addInternalNote, openConversation, retryMessage, sendMessage } from "../whatsapp/send";
import { simulateInbound } from "../whatsapp/webhook";

/** El mensaje ya quedó en el historial; si falló, se informa para mostrar el aviso con la opción de reintentar. */
const outcome = (message: { status: string; errorMessage: string | null }) => ({
  data: { failed: message.status === "fallido" ? (message.errorMessage ?? "No se pudo enviar el mensaje.") : null },
});

export const sendText = action(
  z.object({ conversationId: f.id, body: z.string().max(4096, "Máximo 4096 caracteres."), replyToId: f.optionalId }),
  async (v, user) =>
    outcome(
      await sendMessage(v.conversationId, { kind: "text", body: v.body }, { userId: user.id, replyToId: v.replyToId }),
    ),
);

export const sendTemplate = action(
  z.object({
    conversationId: f.id,
    templateId: f.id,
    values: z.record(z.string(), z.string().max(1000, "Cada dato admite máximo 1000 caracteres.")),
  }),
  async ({ conversationId, ...v }, user) =>
    outcome(await sendMessage(conversationId, { kind: "template", ...v }, { userId: user.id })),
);

export const resend = action(z.object({ messageId: f.id }), async ({ messageId }) =>
  outcome(await retryMessage(messageId)),
);

export const addNote = action(
  z.object({ conversationId: f.id, body: f.required("Escribe la nota.", 5000) }),
  async (v, user) => addInternalNote(v.conversationId, v.body, user.id),
);

/** Marca la conversación como leída, también en el teléfono del cliente (palomitas azules). */
export const markRead = action(z.object({ conversationId: f.id }), async ({ conversationId }) => {
  const [before] = await db
    .select({ unread: conversations.unreadCount })
    .from(conversations)
    .where(eq(conversations.id, conversationId));
  if (!before?.unread) return;
  await db.update(conversations).set({ unreadCount: 0 }).where(eq(conversations.id, conversationId));
  const client = clientFrom(readConfig(await loadSettings()));
  if (!client) return;
  const [last] = await db
    .select({ id: messages.waMessageId })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.direction, "in"),
        eq(messages.isSimulated, false),
        isNotNull(messages.waMessageId),
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(1);
  // No es grave si falla: solo afecta a las palomitas azules.
  if (last?.id) await client.markRead(last.id).catch(() => {});
});

export const updateConversation = action(
  z.object({
    conversationId: f.id,
    status: z.enum(["abierta", "cerrada"]).optional(),
    assigneeId: z.uuid().nullable().optional(),
  }),
  async ({ conversationId, status, assigneeId }) => {
    const [row] = await db
      .update(conversations)
      .set({
        ...(status && { status, ...(status === "cerrada" && { unreadCount: 0 }) }),
        ...(assigneeId !== undefined && { assigneeId }),
      })
      .where(eq(conversations.id, conversationId))
      .returning();
    if (!row) throw new UserError("La conversación ya no existe.");
    if (assigneeId) {
      const [contact] = await db.select().from(contacts).where(eq(contacts.id, row.contactId));
      if (contact && !contact.ownerId) {
        await db.update(contacts).set({ ownerId: assigneeId }).where(eq(contacts.id, contact.id));
      }
    }
  },
);

export const startConversation = action(z.object({ contactId: f.id }), async ({ contactId }) => ({
  redirectTo: `/bandeja?c=${await openConversation(contactId)}`,
}));

export const simulate = action(
  z.object({
    phone: f.required("Escribe un teléfono.", 40),
    name: f.text(120),
    body: f.required("Escribe el mensaje.", 4096),
  }),
  async (v) => {
    const settings = await loadSettings();
    if (isConnected(readConfig(settings))) {
      throw new UserError("WhatsApp ya está conectado: escribe desde un teléfono real para probar.");
    }
    const phone = normalizePhone(v.phone, settings.country);
    if (!phone) throw new UserError("El teléfono no parece válido.", { phone: "Revisa el número." });
    const result = await simulateInbound({ phone, name: v.name ?? undefined, body: v.body });
    if (result.errors.length) throw new UserError("No se pudo simular el mensaje.");
    return { message: "Llegó un mensaje de prueba.", data: result.received[0]?.conversationId };
  },
);

/** Envía por WhatsApp el enlace de la cotización y la marca como enviada. */
export const sendQuote = action(z.object({ quoteId: f.id }), async ({ quoteId }, user) => {
  const [quote] = await db.select().from(quotes).where(eq(quotes.id, quoteId));
  if (!quote) throw new UserError("La cotización ya no existe.");
  if (!quote.contactId) throw new UserError("Asigna un contacto a la cotización para poder enviarla por WhatsApp.");
  const settings = await loadSettings();
  const conversationId = await openConversation(quote.contactId);
  const [row] = await db
    .select({ lastInboundAt: conversations.lastInboundAt, name: contacts.name })
    .from(conversations)
    .innerJoin(contacts, eq(contacts.id, conversations.contactId))
    .where(eq(conversations.id, conversationId));
  if (!windowOpen(row?.lastInboundAt)) {
    throw new UserError(
      "Este cliente no te ha escrito en las últimas 24 horas, así que WhatsApp solo permite enviarle una plantilla. Ábrele la conversación y retómala primero.",
    );
  }
  const total = money(quote.total, { currency: quote.currency, country: settings.country });
  const link = await tenantUrl(`/c/${quote.publicToken}`);
  // Se marca antes de enviar: el enlace solo muestra cotizaciones que ya no son borrador.
  await db.update(quotes).set({ status: "enviada" }).where(and(eq(quotes.id, quoteId), eq(quotes.status, "borrador")));
  const message = await sendMessage(
    conversationId,
    {
      kind: "text",
      body: `Hola ${row!.name.split(" ")[0]}, aquí está tu cotización ${quote.number} por ${total}:\n${link}`,
    },
    { userId: user.id },
  );
  if (message.status === "fallido") throw new UserError(message.errorMessage ?? "No se pudo enviar la cotización.");
  await db.insert(activities).values({
    kind: "sistema",
    body: `Envió la cotización ${quote.number} por WhatsApp.`,
    contactId: quote.contactId,
    dealId: quote.dealId,
    userId: user.id,
  });
  return {
    message: message.status === "simulado" ? "Envío simulado: WhatsApp no está conectado." : "Cotización enviada por WhatsApp.",
    redirectTo: `/bandeja?c=${conversationId}`,
  };
});
