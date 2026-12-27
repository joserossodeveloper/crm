"use server";
import { and, eq, min, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { activeTenant, db, type Db } from "@/db";
import {
  activities,
  contacts,
  deals,
  pipelineStages,
  products,
  quoteItems,
  quotes,
  settings,
  TASK_TYPES,
  tasks,
  type Quote,
} from "@/db/schema";
import { randomToken } from "@/lib/crypto";
import * as f from "@/lib/fields";
import { addDays, fromLocalInput, isoDay } from "@/lib/format";
import { quoteTotals } from "@/lib/quotes";
import { action, UserError } from "../action";
import { loadSettings } from "../settings";
import { scoped } from "../tenants";

const refresh = () => revalidatePath("/", "layout");

/* ------------------------------ Negocios ------------------------------ */

async function stageById(tx: Db, id: string) {
  const [stage] = await tx.select().from(pipelineStages).where(eq(pipelineStages.id, id));
  if (!stage) throw new UserError("Esa etapa ya no existe. Actualiza la página.");
  return stage;
}

async function topPosition(tx: Db, stageId: string) {
  const [row] = await tx.select({ min: min(deals.position) }).from(deals).where(eq(deals.stageId, stageId));
  return (row?.min ?? 0) - 1;
}

/** Cambia la etapa y todo lo que depende de ella: fecha de cierre, motivo de pérdida e historial. */
async function applyStage(
  tx: Db,
  dealId: string,
  stageId: string,
  options: { position?: number; lostReason?: string | null; userId: string },
) {
  const [deal] = await tx.select().from(deals).where(eq(deals.id, dealId)).for("update");
  if (!deal) throw new UserError("El negocio ya no existe.");
  const stage = await stageById(tx, stageId);
  const position = options.position ?? (deal.stageId === stageId ? deal.position : await topPosition(tx, stageId));
  if (deal.stageId === stageId) {
    await tx.update(deals).set({ position }).where(eq(deals.id, dealId));
    return;
  }
  const previous = await stageById(tx, deal.stageId);
  await tx
    .update(deals)
    .set({
      stageId,
      position,
      stageChangedAt: new Date(),
      closedAt: stage.kind === "abierta" ? null : previous.kind === stage.kind ? deal.closedAt : new Date(),
      lostReason: stage.kind === "perdida" ? (options.lostReason ?? null) : null,
    })
    .where(eq(deals.id, dealId));
  const reason = stage.kind === "perdida" && options.lostReason ? ` Motivo: ${options.lostReason}.` : "";
  await tx.insert(activities).values({
    kind: "sistema",
    body: `Movió “${deal.title}” de ${previous.name} a ${stage.name}.${reason}`,
    dealId,
    contactId: deal.contactId,
    companyId: deal.companyId,
    userId: options.userId,
  });
  if (stage.kind === "ganada" && deal.contactId) {
    await tx.update(contacts).set({ stage: "cliente" }).where(eq(contacts.id, deal.contactId));
  }
}

export const saveDeal = action(
  z.object({
    id: f.optionalId,
    title: f.required("Escribe qué estás vendiendo.", 200),
    contactId: f.optionalId,
    companyId: f.optionalId,
    stageId: f.id,
    amount: f.amount().default(0),
    expectedClose: f.day,
    ownerId: f.optionalId,
    notes: f.text(5000),
    lostReason: f.text(200),
  }),
  async ({ id, stageId, lostReason, ...v }, user) => {
    const savedId = await db.transaction(async (tx) => {
      if (!v.companyId && v.contactId) {
        const [c] = await tx.select({ companyId: contacts.companyId }).from(contacts).where(eq(contacts.id, v.contactId));
        v.companyId = c?.companyId ?? null;
      }
      if (id) {
        await tx.update(deals).set(v).where(eq(deals.id, id));
        await applyStage(tx, id, stageId, { lostReason, userId: user.id });
        return id;
      }
      const stage = await stageById(tx, stageId);
      const [created] = await tx
        .insert(deals)
        .values({
          ...v,
          stageId,
          position: await topPosition(tx, stageId),
          closedAt: stage.kind === "abierta" ? null : new Date(),
          lostReason: stage.kind === "perdida" ? lostReason : null,
        })
        .returning({ id: deals.id });
      await tx.insert(activities).values({
        kind: "sistema",
        body: `Creó el negocio “${v.title}”.`,
        dealId: created!.id,
        contactId: v.contactId,
        companyId: v.companyId,
        userId: user.id,
      });
      if (stage.kind === "ganada" && v.contactId) {
        await tx.update(contacts).set({ stage: "cliente" }).where(eq(contacts.id, v.contactId));
      }
      return created!.id;
    });
    refresh();
    return { message: id ? "Negocio guardado." : "Negocio creado.", data: savedId };
  },
);

export const moveDeal = action(
  z.object({ id: f.id, stageId: f.id, position: z.number().optional(), lostReason: f.text(200) }),
  async ({ id, stageId, position, lostReason }, user) => {
    await db.transaction((tx) => applyStage(tx, id, stageId, { position, lostReason, userId: user.id }));
    refresh();
  },
);

export const deleteDeal = action(
  z.object({ id: f.id }),
  async ({ id }) => {
    await db.delete(deals).where(eq(deals.id, id));
    refresh();
    return { message: "Negocio eliminado.", redirectTo: "/negocios" };
  },
  { admin: true },
);

/* ------------------------------ Tareas ------------------------------ */

export const saveTask = action(
  z.object({
    id: f.optionalId,
    title: f.required("Escribe qué hay que hacer.", 200),
    description: f.text(5000),
    type: z.enum(TASK_TYPES).default("otra"),
    priority: z.enum(["baja", "normal", "alta"]).default("normal"),
    dueAt: f.localDateTime,
    assigneeId: f.optionalId,
    contactId: f.optionalId,
    dealId: f.optionalId,
  }),
  async ({ id, dueAt, ...v }) => {
    const { timezone } = await loadSettings();
    const values = { ...v, dueAt: dueAt ? fromLocalInput(dueAt, timezone) : null };
    if (id) await db.update(tasks).set(values).where(eq(tasks.id, id));
    else await db.insert(tasks).values(values);
    refresh();
    return { message: id ? "Tarea guardada." : "Tarea creada." };
  },
);

export const toggleTask = action(z.object({ id: f.id, done: z.boolean() }), async ({ id, done }, user) => {
  const [task] = await db
    .update(tasks)
    .set({ completedAt: done ? new Date() : null })
    .where(eq(tasks.id, id))
    .returning();
  if (done && task && (task.contactId || task.dealId)) {
    await db.insert(activities).values({
      kind: "sistema",
      body: `Completó la tarea “${task.title}”.`,
      contactId: task.contactId,
      dealId: task.dealId,
      userId: user.id,
    });
  }
  refresh();
});

export const deleteTask = action(z.object({ id: f.id }), async ({ id }) => {
  await db.delete(tasks).where(eq(tasks.id, id));
  refresh();
  return { message: "Tarea eliminada." };
});

/* ------------------------------ Productos ------------------------------ */

export const saveProduct = action(
  z.object({
    id: f.optionalId,
    name: f.required("Escribe el nombre del producto o servicio.", 200),
    sku: f.text(60),
    description: f.text(2000),
    price: f.amount(),
    unit: f.text(40),
    active: f.checkbox,
  }),
  async ({ id, ...v }) => {
    if (id) await db.update(products).set(v).where(eq(products.id, id));
    else await db.insert(products).values(v);
    refresh();
    return { message: id ? "Producto guardado." : "Producto creado." };
  },
);

export const deleteProduct = action(
  z.object({ id: f.id }),
  async ({ id }) => {
    await db.delete(products).where(eq(products.id, id));
    refresh();
    return { message: "Producto eliminado." };
  },
  { admin: true },
);

/* ------------------------------ Cotizaciones ------------------------------ */

const itemSchema = z.object({
  productId: f.optionalId,
  description: f.required("Cada renglón necesita una descripción.", 1000),
  quantity: z.coerce.number({ error: "Cantidad no válida." }).positive("La cantidad debe ser mayor que cero.").max(1e8),
  unitPrice: f.amount(),
  discountPct: z.coerce.number().min(0).max(100, "El descuento no puede pasar de 100 %."),
  taxRate: z.coerce.number().min(0).max(100, "El impuesto no puede pasar de 100 %."),
});

export const saveQuote = action(
  z.object({
    id: f.optionalId,
    contactId: f.optionalId,
    companyId: f.optionalId,
    dealId: f.optionalId,
    issueDate: z.iso.date("Indica la fecha."),
    validUntil: f.day,
    notes: f.text(5000),
    terms: f.text(5000),
    items: z.array(itemSchema).min(1, "Agrega al menos un renglón.").max(200),
  }),
  async ({ id, items, ...v }, user) => {
    if (v.validUntil && v.validUntil < v.issueDate) {
      throw new UserError("La vigencia no puede ser anterior a la fecha de la cotización.");
    }
    if (!v.companyId && v.contactId) {
      const [c] = await db.select({ companyId: contacts.companyId }).from(contacts).where(eq(contacts.id, v.contactId));
      v.companyId = c?.companyId ?? null;
    }
    const totals = quoteTotals(items);
    const savedId = await db.transaction(async (tx) => {
      let quoteId = id;
      if (quoteId) {
        const [current] = await tx.select({ status: quotes.status }).from(quotes).where(eq(quotes.id, quoteId)).for("update");
        if (!current) throw new UserError("La cotización ya no existe.");
        if (current.status === "aceptada") {
          throw new UserError("El cliente ya aceptó esta cotización. Duplícala para hacer cambios.");
        }
        await tx.update(quotes).set({ ...v, ...totals }).where(eq(quotes.id, quoteId));
        await tx.delete(quoteItems).where(eq(quoteItems.quoteId, quoteId));
      } else {
        // El contador se incrementa de forma atómica: nunca hay dos cotizaciones con el mismo número.
        const [s] = await tx
          .update(settings)
          .set({ quoteNextNumber: sql`${settings.quoteNextNumber} + 1` })
          .where(eq(settings.id, 1))
          .returning();
        const [created] = await tx
          .insert(quotes)
          .values({
            ...v,
            ...totals,
            number: `${s!.quotePrefix}${String(s!.quoteNextNumber - 1).padStart(4, "0")}`,
            publicToken: randomToken(24),
            currency: s!.currency,
            taxName: s!.taxName,
            ownerId: user.id,
          })
          .returning({ id: quotes.id });
        quoteId = created!.id;
      }
      await tx.insert(quoteItems).values(items.map((item, position) => ({ ...item, quoteId, position })));
      return quoteId;
    });
    refresh();
    return { message: "Cotización guardada.", redirectTo: `/cotizaciones/${savedId}` };
  },
);

export const setQuoteStatus = action(
  z.object({ id: f.id, status: z.enum(["borrador", "enviada", "aceptada", "rechazada"]) }),
  async ({ id, status }, user) => {
    const [quote] = await db
      .update(quotes)
      .set({ status, respondedAt: status === "aceptada" || status === "rechazada" ? new Date() : null })
      .where(eq(quotes.id, id))
      .returning();
    if (!quote) throw new UserError("La cotización ya no existe.");
    await logQuote(quote, `Marcó la cotización ${quote.number} como ${status}.`, user.id);
    refresh();
    return { message: "Estado actualizado." };
  },
);

async function logQuote(quote: Quote, body: string, userId: string | null) {
  if (!quote.contactId && !quote.companyId && !quote.dealId) return;
  await db.insert(activities).values({
    kind: "sistema",
    body,
    contactId: quote.contactId,
    companyId: quote.companyId,
    dealId: quote.dealId,
    userId,
  });
}

export const duplicateQuote = action(z.object({ id: f.id }), async ({ id }, user) => {
  const [quote] = await db.select().from(quotes).where(eq(quotes.id, id));
  if (!quote) throw new UserError("La cotización ya no existe.");
  const s = await loadSettings();
  const today = isoDay(new Date(), s.timezone);
  const newId = await db.transaction(async (tx) => {
    const items = await tx.select().from(quoteItems).where(eq(quoteItems.quoteId, id)).orderBy(quoteItems.position);
    const [counter] = await tx
      .update(settings)
      .set({ quoteNextNumber: sql`${settings.quoteNextNumber} + 1` })
      .where(eq(settings.id, 1))
      .returning();
    const [created] = await tx
      .insert(quotes)
      .values({
        contactId: quote.contactId,
        companyId: quote.companyId,
        dealId: quote.dealId,
        currency: quote.currency,
        taxName: quote.taxName,
        subtotal: quote.subtotal,
        discount: quote.discount,
        tax: quote.tax,
        total: quote.total,
        notes: quote.notes,
        terms: quote.terms,
        number: `${counter!.quotePrefix}${String(counter!.quoteNextNumber - 1).padStart(4, "0")}`,
        publicToken: randomToken(24),
        issueDate: today,
        validUntil: quote.validUntil ? addDays(today, 15) : null,
        ownerId: user.id,
      })
      .returning({ id: quotes.id });
    if (items.length) {
      await tx.insert(quoteItems).values(items.map(({ id: _id, ...item }) => ({ ...item, quoteId: created!.id })));
    }
    return created!.id;
  });
  refresh();
  return { message: "Se creó una copia.", redirectTo: `/cotizaciones/${newId}/editar` };
});

export const deleteQuote = action(
  z.object({ id: f.id }),
  async ({ id }) => {
    await db.delete(quotes).where(eq(quotes.id, id));
    refresh();
    return { message: "Cotización eliminada.", redirectTo: "/cotizaciones" };
  },
  { admin: true },
);

/** Respuesta del cliente desde el enlace público. No requiere sesión: la autoriza el enlace secreto. */
export const respondQuote = scoped(async (token: string, accept: boolean): Promise<{ ok: boolean; error?: string }> => {
  if (activeTenant()?.status !== "activa") return { ok: false, error: "Esta cotización ya no se puede responder." };
  if (typeof token !== "string" || token.length < 20 || typeof accept !== "boolean") return { ok: false };
  const { timezone } = await loadSettings();
  const today = isoDay(new Date(), timezone);
  const [quote] = await db
    .update(quotes)
    .set({ status: accept ? "aceptada" : "rechazada", respondedAt: new Date() })
    .where(
      and(
        eq(quotes.publicToken, token),
        eq(quotes.status, "enviada"),
        sql`(${quotes.validUntil} is null or ${quotes.validUntil} >= ${today}::date)`,
      ),
    )
    .returning();
  if (!quote) return { ok: false, error: "Esta cotización ya no se puede responder." };
  await logQuote(quote, `El cliente ${accept ? "aceptó" : "rechazó"} la cotización ${quote.number}.`, null);
  if (accept && quote.ownerId) {
    await db.insert(tasks).values({
      title: `Dar seguimiento: aceptaron la cotización ${quote.number}`,
      priority: "alta",
      dueAt: new Date(),
      assigneeId: quote.ownerId,
      contactId: quote.contactId,
      dealId: quote.dealId,
    });
  }
  refresh();
  return { ok: true };
});
