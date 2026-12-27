import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { contacts, conversations, users, type Contact, type Conversation } from "@/db/schema";
import { formatPhone, phoneFromWaId, phoneKey } from "@/lib/phone";

export type WhatsAppIdentity = {
  waId?: string | null;
  userId?: string | null;
  username?: string | null;
  name?: string | null;
};

/**
 * Encuentra al contacto por BSUID o por teléfono, y si no existe lo crea.
 * De paso completa los identificadores que falten en la ficha.
 */
export async function resolveContact(
  tx: Db,
  who: WhatsAppIdentity,
  defaults: { source: string },
): Promise<{ contact: Contact; isNew: boolean } | null> {
  const phone = phoneFromWaId(who.waId);
  const key = phoneKey(phone);
  if (!key && !who.userId) return null;

  const byUser = who.userId
    ? (await tx.select().from(contacts).where(eq(contacts.waUserId, who.userId)))[0]
    : undefined;
  const byPhone = key ? (await tx.select().from(contacts).where(eq(contacts.phoneKey, key)))[0] : undefined;
  const found = byUser ?? byPhone;

  if (found) {
    const patch: Partial<Contact> = {};
    if (who.waId && found.waId !== who.waId && (!found.phoneKey || found.phoneKey === key)) patch.waId = who.waId;
    if (who.userId && !found.waUserId) patch.waUserId = who.userId;
    if (who.username && found.waUsername !== who.username) patch.waUsername = who.username;
    // El teléfono es único: solo se completa si no pertenece ya a otra ficha.
    if (!found.phoneKey && key && !byPhone) Object.assign(patch, { phone, phoneKey: key });
    if (Object.keys(patch).length) {
      const [updated] = await tx.update(contacts).set(patch).where(eq(contacts.id, found.id)).returning();
      return { contact: updated!, isNew: false };
    }
    return { contact: found, isNew: false };
  }

  const name =
    who.name?.trim() || (who.username ? `@${who.username}` : "") || formatPhone(phone) || "Cliente de WhatsApp";
  const [created] = await tx
    .insert(contacts)
    .values({
      name,
      phone,
      phoneKey: key,
      waId: who.waId ?? null,
      waUserId: who.userId ?? null,
      waUsername: who.username ?? null,
      source: defaults.source,
    })
    .onConflictDoNothing()
    .returning();
  if (created) return { contact: created, isNew: true };
  // Otro aviso simultáneo creó el mismo contacto: se usa ese.
  const [existing] = await tx
    .select()
    .from(contacts)
    .where(who.userId ? eq(contacts.waUserId, who.userId) : eq(contacts.phoneKey, key!));
  if (existing) return { contact: existing, isNew: false };
  const [samePhone] = key ? await tx.select().from(contacts).where(eq(contacts.phoneKey, key)) : [];
  return samePhone ? { contact: samePhone, isNew: false } : null;
}

export async function ensureConversation(
  tx: Db,
  contact: Pick<Contact, "id" | "ownerId">,
): Promise<{ conversation: Conversation; isNew: boolean }> {
  const [created] = await tx
    .insert(conversations)
    .values({ contactId: contact.id, assigneeId: contact.ownerId })
    .onConflictDoNothing()
    .returning();
  if (created) return { conversation: created, isNew: true };
  const [existing] = await tx.select().from(conversations).where(eq(conversations.contactId, contact.id));
  return { conversation: existing!, isNew: false };
}

/** Reparte por turnos: elige al vendedor activo que lleva más tiempo sin recibir un cliente. */
export async function nextAssignee(tx: Db): Promise<string | null> {
  const pick = (role?: "vendedor") =>
    tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.active, true), eq(users.isSupport, false), role ? eq(users.role, role) : undefined))
      .orderBy(sql`${users.lastAssignedAt} asc nulls first`, asc(users.createdAt))
      .limit(1);
  const [user] = (await pick("vendedor")).concat(await pick());
  if (!user) return null;
  await tx.update(users).set({ lastAssignedAt: new Date() }).where(eq(users.id, user.id));
  return user.id;
}

/** Aplica un cambio de número o de BSUID avisado por WhatsApp sin duplicar la ficha. */
export async function updateIdentity(
  tx: Db,
  previous: WhatsAppIdentity,
  next: WhatsAppIdentity,
): Promise<Contact | null> {
  const previousKey = phoneKey(phoneFromWaId(previous.waId));
  const [found] = previous.userId
    ? await tx.select().from(contacts).where(eq(contacts.waUserId, previous.userId))
    : [];
  const [byPhone] =
    !found && previousKey ? await tx.select().from(contacts).where(eq(contacts.phoneKey, previousKey)) : [];
  const contact = found ?? byPhone;
  if (!contact) return null;

  const patch: Partial<Contact> = {};
  const phone = phoneFromWaId(next.waId);
  const key = phoneKey(phone);
  if (key && key !== contact.phoneKey) {
    const [taken] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.phoneKey, key), ne(contacts.id, contact.id)));
    if (!taken) Object.assign(patch, { phone, phoneKey: key, waId: next.waId });
  }
  if (next.userId && next.userId !== contact.waUserId) {
    const [taken] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.waUserId, next.userId), ne(contacts.id, contact.id)));
    if (!taken) patch.waUserId = next.userId;
  }
  if (!Object.keys(patch).length) return contact;
  const [updated] = await tx.update(contacts).set(patch).where(eq(contacts.id, contact.id)).returning();
  return updated!;
}

