import "server-only";
import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { contacts, conversations, mediaFiles, messages, quickReplies, users, waTemplates } from "@/db/schema";
import { windowClosesAt, windowOpen } from "@/lib/whatsapp/rules";
import { matches, phoneMatches } from "../sql";
import { getContact } from "./crm";
import { scoped } from "../tenants";

export type InboxFilter = "todas" | "mias" | "sin_leer" | "sin_asignar" | "cerradas";

export const listConversations = scoped(async function listConversations(filter: InboxFilter, q: string, userId: string, limit: number = 60) {
  const search = q.trim();
  return db
    .select({
      id: conversations.id,
      contactId: contacts.id,
      name: contacts.name,
      phone: contacts.phone,
      status: conversations.status,
      unread: conversations.unreadCount,
      lastMessageAt: conversations.lastMessageAt,
      lastDirection: conversations.lastDirection,
      preview: conversations.lastPreview,
      assignee: users.name,
    })
    .from(conversations)
    .innerJoin(contacts, eq(contacts.id, conversations.contactId))
    .leftJoin(users, eq(users.id, conversations.assigneeId))
    .where(
      and(
        search
          ? or(matches([contacts.name], search), phoneMatches(contacts.phoneKey, search) ?? undefined)
          : eq(conversations.status, filter === "cerradas" ? "cerrada" : "abierta"),
        filter === "mias" ? eq(conversations.assigneeId, userId) : undefined,
        filter === "sin_asignar" ? isNull(conversations.assigneeId) : undefined,
        filter === "sin_leer" ? sql`${conversations.unreadCount} > 0` : undefined,
      ),
    )
    .orderBy(desc(conversations.lastMessageAt))
    .limit(limit);
});
export type InboxItem = Awaited<ReturnType<typeof listConversations>>[number];

const THREAD_LIMIT = 300;

export const getThread = scoped(async function getThread(conversationId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return null;
  const [conversation] = await db.select().from(conversations).where(eq(conversations.id, conversationId));
  if (!conversation) return null;
  const [contact, rows] = await Promise.all([
    getContact(conversation.contactId),
    db
      .select({
        id: messages.id,
        direction: messages.direction,
        type: messages.type,
        body: messages.body,
        payload: messages.payload,
        status: messages.status,
        errorMessage: messages.errorMessage,
        templateName: messages.templateName,
        reaction: messages.reaction,
        replyToId: messages.replyToId,
        isAuto: messages.isAuto,
        isSimulated: messages.isSimulated,
        createdAt: messages.createdAt,
        user: users.name,
        mediaId: messages.mediaId,
        mediaMime: mediaFiles.mime,
        mediaName: mediaFiles.filename,
        mediaSize: mediaFiles.size,
        mediaStatus: mediaFiles.status,
      })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.userId))
      .leftJoin(mediaFiles, eq(mediaFiles.id, messages.mediaId))
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(THREAD_LIMIT),
  ]);
  if (!contact) return null;
  return {
    id: conversation.id,
    status: conversation.status,
    assigneeId: conversation.assigneeId,
    unread: conversation.unreadCount,
    windowOpen: windowOpen(conversation.lastInboundAt),
    windowClosesAt: windowClosesAt(conversation.lastInboundAt),
    contact: {
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      username: contact.waUsername,
      email: contact.email,
      company: contact.company?.name ?? null,
      companyId: contact.companyId,
      stage: contact.stage,
      optedOut: !!contact.optedOutAt,
      notes: contact.notes,
      tags: contact.tags.map(({ id, name, color }) => ({ id, name, color })),
      deals: contact.deals,
      tasks: contact.tasks,
    },
    truncated: rows.length === THREAD_LIMIT,
    messages: rows.reverse(),
  };
});
export type Thread = NonNullable<Awaited<ReturnType<typeof getThread>>>;
export type ThreadMessage = Thread["messages"][number];

export const getQuickReplies = scoped(async () => db.select().from(quickReplies).orderBy(asc(quickReplies.shortcut)));
export const getTemplates = scoped(async () =>
  db.select().from(waTemplates).orderBy(sql`${waTemplates.status} <> 'APPROVED'`, asc(waTemplates.name)));
