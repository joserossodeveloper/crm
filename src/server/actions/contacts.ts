"use server";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, type Db } from "@/db";
import {
  activities,
  companies,
  CONTACT_STAGES,
  contacts,
  contactTags,
  conversations,
  deals,
  messages,
  quotes,
  tags,
  tasks,
  type Contact,
} from "@/db/schema";
import * as f from "@/lib/fields";
import { CONTACT_STAGE_LABELS } from "@/lib/labels";
import { normalizePhone, phoneKey } from "@/lib/phone";
import { action, UserError } from "../action";
import { loadSettings } from "../settings";
import { fold } from "../sql";

const refresh = () => revalidatePath("/", "layout");

/** Usa la empresa elegida o crea una con el nombre escrito. */
async function companyFor(tx: Db, companyId: string | null, newName: string | null, ownerId: string | null) {
  if (companyId || !newName) return companyId;
  const [existing] = await tx
    .select({ id: companies.id })
    .from(companies)
    .where(sql`${fold(companies.name)} = ${fold(sql`${newName}::text`)}`)
    .limit(1);
  if (existing) return existing.id;
  const [created] = await tx.insert(companies).values({ name: newName, ownerId }).returning({ id: companies.id });
  return created!.id;
}

export const saveContact = action(
  z.object({
    id: f.optionalId,
    name: f.required("Escribe el nombre del contacto.", 160),
    phone: f.text(40),
    email: f.email,
    companyId: f.optionalId,
    companyIdNew: f.text(160),
    position: f.text(120),
    source: f.text(60),
    stage: z.enum(CONTACT_STAGES).default("nuevo"),
    ownerId: f.optionalId,
    city: f.text(120),
    notes: f.text(5000),
    marketingOptIn: f.checkbox,
    "tags[]": f.idList,
  }),
  async ({ id, companyIdNew, "tags[]": tagIds, ...v }, user) => {
    const { country } = await loadSettings();
    const phone = normalizePhone(v.phone, country);
    if (v.phone && !phone) {
      throw new UserError("El teléfono no parece válido. Incluye el código de país si es de otro país, por ejemplo +57.", {
        phone: "Revisa el número.",
      });
    }
    const key = phoneKey(phone);
    if (key) {
      const [taken] = await db
        .select({ name: contacts.name })
        .from(contacts)
        .where(and(eq(contacts.phoneKey, key), id ? ne(contacts.id, id) : undefined));
      if (taken) throw new UserError(`Ese teléfono ya pertenece a ${taken.name}.`, { phone: `Ya lo tiene ${taken.name}.` });
    }
    const saved = await db.transaction(async (tx) => {
      const companyId = await companyFor(tx, v.companyId, companyIdNew, v.ownerId);
      const values = { ...v, phone, phoneKey: key, companyId };
      let contactId = id;
      if (contactId) {
        const [before] = await tx.select().from(contacts).where(eq(contacts.id, contactId));
        if (!before) throw new UserError("El contacto ya no existe.");
        await tx
          .update(contacts)
          .set({
            ...values,
            // Si cambia el teléfono, el identificador anterior de WhatsApp deja de ser válido.
            ...(before.phoneKey !== key && { waId: null }),
            ...(v.marketingOptIn && !before.marketingOptIn && { marketingOptInAt: new Date(), optedOutAt: null }),
          })
          .where(eq(contacts.id, contactId));
      } else {
        const [created] = await tx
          .insert(contacts)
          .values({ ...values, marketingOptInAt: v.marketingOptIn ? new Date() : null })
          .returning({ id: contacts.id });
        contactId = created!.id;
        await tx.insert(activities).values({ kind: "sistema", body: "Creó el contacto.", contactId, userId: user.id });
      }
      await tx.delete(contactTags).where(eq(contactTags.contactId, contactId));
      if (tagIds.length) await tx.insert(contactTags).values(tagIds.map((tagId) => ({ contactId, tagId })));
      return contactId;
    });
    refresh();
    return {
      message: id ? "Contacto guardado." : "Contacto creado.",
      data: saved,
      redirectTo: id ? undefined : `/contactos/${saved}`,
    };
  },
);

/** Cambios rápidos desde la bandeja y la ficha, sin abrir el formulario completo. */
export const updateContact = action(
  z.object({
    id: f.id,
    stage: z.enum(CONTACT_STAGES).optional(),
    ownerId: z.uuid().nullable().optional(),
    tagIds: z.array(z.uuid()).optional(),
  }),
  async ({ id, stage, ownerId, tagIds }, user) => {
    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(contacts).where(eq(contacts.id, id));
      if (!before) throw new UserError("El contacto ya no existe.");
      const patch: Partial<Contact> = {};
      if (stage && stage !== before.stage) {
        patch.stage = stage;
        await tx.insert(activities).values({
          kind: "sistema",
          body: `Cambió la etapa a “${CONTACT_STAGE_LABELS[stage]}”.`,
          contactId: id,
          userId: user.id,
        });
      }
      if (ownerId !== undefined) patch.ownerId = ownerId;
      if (Object.keys(patch).length) await tx.update(contacts).set(patch).where(eq(contacts.id, id));
      if (tagIds) {
        await tx.delete(contactTags).where(eq(contactTags.contactId, id));
        if (tagIds.length) await tx.insert(contactTags).values(tagIds.map((tagId) => ({ contactId: id, tagId })));
      }
    });
    refresh();
  },
);

export const deleteContact = action(
  z.object({ id: f.id }),
  async ({ id }) => {
    await db.delete(contacts).where(eq(contacts.id, id));
    refresh();
    return { message: "Contacto eliminado.", redirectTo: "/contactos" };
  },
  { admin: true },
);

/** Une dos fichas de la misma persona: `id` se conserva y `duplicateId` desaparece. */
export const mergeContacts = action(
  z.object({ id: f.id, duplicateId: z.uuid("Elige el contacto duplicado.") }),
  async ({ id, duplicateId }, user) => {
    if (id === duplicateId) throw new UserError("Elige un contacto distinto.");
    await db.transaction(async (tx) => {
      const rows = await tx.select().from(contacts).where(inArray(contacts.id, [id, duplicateId])).for("update");
      const keep = rows.find((c) => c.id === id);
      const gone = rows.find((c) => c.id === duplicateId);
      if (!keep || !gone) throw new UserError("Uno de los contactos ya no existe.");

      const chats = await tx.select().from(conversations).where(inArray(conversations.contactId, [id, duplicateId]));
      const keepChat = chats.find((c) => c.contactId === id);
      const goneChat = chats.find((c) => c.contactId === duplicateId);
      if (goneChat && !keepChat) {
        await tx.update(conversations).set({ contactId: id }).where(eq(conversations.id, goneChat.id));
      } else if (goneChat && keepChat) {
        await tx.update(messages).set({ conversationId: keepChat.id }).where(eq(messages.conversationId, goneChat.id));
        const latest = goneChat.lastMessageAt > keepChat.lastMessageAt ? goneChat : keepChat;
        const inboundTimes = [goneChat.lastInboundAt, keepChat.lastInboundAt].filter((d) => d !== null);
        await tx
          .update(conversations)
          .set({
            unreadCount: keepChat.unreadCount + goneChat.unreadCount,
            lastMessageAt: latest.lastMessageAt,
            lastPreview: latest.lastPreview,
            lastDirection: latest.lastDirection,
            lastInboundAt: inboundTimes.length ? new Date(Math.max(...inboundTimes.map(Number))) : null,
          })
          .where(eq(conversations.id, keepChat.id));
        await tx.delete(conversations).where(eq(conversations.id, goneChat.id));
      }
      for (const table of [deals, tasks, activities, quotes]) {
        await tx.update(table).set({ contactId: id }).where(eq(table.contactId, duplicateId));
      }
      const goneTags = await tx.select().from(contactTags).where(eq(contactTags.contactId, duplicateId));
      if (goneTags.length) {
        await tx
          .insert(contactTags)
          .values(goneTags.map((t) => ({ contactId: id, tagId: t.tagId })))
          .onConflictDoNothing();
      }
      // Se borra antes de copiar datos, porque el teléfono y el usuario de WhatsApp no se pueden repetir.
      await tx.delete(contacts).where(eq(contacts.id, duplicateId));
      const fill = <K extends keyof Contact>(key: K) => keep[key] ?? gone[key];
      const phoneFrom = keep.phoneKey ? keep : gone;
      await tx
        .update(contacts)
        .set({
          phone: phoneFrom.phone,
          phoneKey: phoneFrom.phoneKey,
          waId: phoneFrom.waId,
          waUserId: fill("waUserId"),
          waUsername: fill("waUsername"),
          email: fill("email"),
          companyId: fill("companyId"),
          position: fill("position"),
          source: fill("source"),
          city: fill("city"),
          ownerId: fill("ownerId"),
          optedOutAt: fill("optedOutAt"),
          notes: [keep.notes, gone.notes].filter(Boolean).join("\n\n") || null,
        })
        .where(eq(contacts.id, id));
      await tx.insert(activities).values({
        kind: "sistema",
        body: `Unió esta ficha con el duplicado “${gone.name}”.`,
        contactId: id,
        userId: user.id,
      });
    });
    refresh();
    return { message: "Contactos unidos." };
  },
);

export const addActivity = action(
  z.object({
    contactId: f.optionalId,
    companyId: f.optionalId,
    dealId: f.optionalId,
    kind: z.enum(["nota", "llamada", "reunion", "correo"]),
    body: f.required("Escribe qué pasó.", 5000),
  }),
  async (v, user) => {
    if (!v.contactId && !v.companyId && !v.dealId) throw new UserError("Falta indicar a qué corresponde la nota.");
    await db.insert(activities).values({ ...v, userId: user.id });
    refresh();
  },
);

export const deleteActivity = action(z.object({ id: f.id }), async ({ id }, user) => {
  const [row] = await db.select().from(activities).where(eq(activities.id, id));
  if (!row) return;
  if (row.kind === "sistema") throw new UserError("Los cambios automáticos no se pueden borrar.");
  if (row.userId !== user.id && user.role !== "admin") throw new UserError("Solo puedes borrar tus propias notas.");
  await db.delete(activities).where(eq(activities.id, id));
  refresh();
});

const importRow = z.object({
  name: z.string().max(300).optional(),
  phone: z.string().max(60).optional(),
  email: z.string().max(300).optional(),
  company: z.string().max(300).optional(),
  position: z.string().max(300).optional(),
  city: z.string().max(300).optional(),
  source: z.string().max(100).optional(),
  notes: z.string().max(5000).optional(),
  tags: z.string().max(500).optional(),
});

export type ImportSummary = { created: number; updated: number; skipped: { row: number; reason: string }[] };

/** Importa un bloque de filas. Si el teléfono o el correo ya existe, completa los datos vacíos de esa ficha. */
export const importContacts = action(
  z.object({ offset: z.number().int().min(0), rows: z.array(importRow).max(200) }),
  async ({ offset, rows }, user) => {
    const { country } = await loadSettings();
    const summary: ImportSummary = { created: 0, updated: 0, skipped: [] };
    const tagIds = new Map((await db.select().from(tags)).map((t) => [t.name.toLowerCase(), t.id]));
    for (const [i, raw] of rows.entries()) {
      const row = Object.fromEntries(
        Object.entries(raw).map(([k, v]) => [k, v?.trim() || null]),
      ) as Record<keyof typeof raw, string | null>;
      const skip = (reason: string) => summary.skipped.push({ row: offset + i + 1, reason });
      const phone = normalizePhone(row.phone, country);
      if (row.phone && !phone) {
        skip(`Teléfono no válido: ${row.phone}`);
        continue;
      }
      const email = row.email?.toLowerCase() ?? null;
      if (email && !z.email().safeParse(email).success) {
        skip(`Correo no válido: ${row.email}`);
        continue;
      }
      const name = row.name ?? email ?? phone;
      if (!name) {
        skip("Fila vacía");
        continue;
      }
      await db.transaction(async (tx) => {
        const key = phoneKey(phone);
        const [byPhone] = key ? await tx.select().from(contacts).where(eq(contacts.phoneKey, key)) : [];
        const [byEmail] =
          !byPhone && email ? await tx.select().from(contacts).where(eq(contacts.email, email)).limit(1) : [];
        const existing = byPhone ?? byEmail;
        const companyId = existing?.companyId ?? (await companyFor(tx, null, row.company, user.id));
        const extra = { position: row.position, city: row.city, source: row.source, notes: row.notes };
        let contactId: string;
        if (existing) {
          contactId = existing.id;
          await tx
            .update(contacts)
            .set({
              companyId,
              email: existing.email ?? email,
              ...(!existing.phoneKey && key && { phone, phoneKey: key }),
              position: existing.position ?? extra.position,
              city: existing.city ?? extra.city,
              source: existing.source ?? extra.source,
              notes: existing.notes ?? extra.notes,
            })
            .where(eq(contacts.id, contactId));
          summary.updated++;
        } else {
          const [created] = await tx
            .insert(contacts)
            .values({ ...extra, name: name.slice(0, 160), phone, phoneKey: key, email, companyId, ownerId: user.id, source: row.source ?? "Importado" })
            .returning({ id: contacts.id });
          contactId = created!.id;
          summary.created++;
        }
        for (const tagName of new Set(row.tags?.split(/[,;|]/).map((t) => t.trim().slice(0, 40)).filter(Boolean))) {
          let tagId = tagIds.get(tagName.toLowerCase());
          if (!tagId) {
            const [tag] = await tx.insert(tags).values({ name: tagName }).returning({ id: tags.id });
            tagId = tag!.id;
            tagIds.set(tagName.toLowerCase(), tagId);
          }
          await tx.insert(contactTags).values({ contactId, tagId }).onConflictDoNothing();
        }
      });
    }
    refresh();
    return { data: summary };
  },
);

/* ------------------------------ Empresas ------------------------------ */

export const saveCompany = action(
  z.object({
    id: f.optionalId,
    name: f.required("Escribe el nombre de la empresa.", 160),
    taxId: f.text(60),
    industry: f.text(120),
    website: f.website,
    phone: f.text(40),
    email: f.email,
    address: f.text(300),
    city: f.text(120),
    notes: f.text(5000),
    ownerId: f.optionalId,
  }),
  async ({ id, ...v }) => {
    const [saved] = id
      ? await db.update(companies).set(v).where(eq(companies.id, id)).returning({ id: companies.id })
      : await db.insert(companies).values(v).returning({ id: companies.id });
    if (!saved) throw new UserError("La empresa ya no existe.");
    refresh();
    return {
      message: id ? "Empresa guardada." : "Empresa creada.",
      redirectTo: id ? undefined : `/empresas/${saved.id}`,
    };
  },
);

export const deleteCompany = action(
  z.object({ id: f.id }),
  async ({ id }) => {
    await db.delete(companies).where(eq(companies.id, id));
    refresh();
    return { message: "Empresa eliminada.", redirectTo: "/empresas" };
  },
  { admin: true },
);
