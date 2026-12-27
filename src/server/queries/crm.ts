import "server-only";
import { and, asc, count, desc, eq, exists, gte, inArray, isNotNull, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import {
  activities,
  companies,
  CONTACT_STAGES,
  contacts,
  contactTags,
  conversations,
  deals,
  pipelineStages,
  products,
  quotes,
  tags,
  tasks,
  users,
} from "@/db/schema";
import { formatPhone } from "@/lib/phone";
import { matches, phoneMatches } from "../sql";
import { scoped } from "../tenants";

export const PAGE_SIZE = 50;
const isUuid = (v: string | undefined): v is string => !!v && /^[0-9a-f-]{36}$/i.test(v);

/** Personas a las que se les puede asignar trabajo. */
export const getTeam = cache(
  scoped(async () =>
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.active, true), eq(users.isSupport, false)))
      .orderBy(asc(users.name)),
  ),
);
export const getTags = cache(scoped(async () => db.select().from(tags).orderBy(asc(tags.name))));
export const getStages = cache(scoped(async () => db.select().from(pipelineStages).orderBy(asc(pipelineStages.position))));

/* ------------------------------ Contactos ------------------------------ */

export type ContactFilters = { q?: string; etapa?: string; etiqueta?: string; responsable?: string; orden?: string };

function contactConditions(f: ContactFilters): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];
  const q = f.q?.trim();
  if (q) {
    conditions.push(
      or(
        matches([contacts.name, contacts.email, contacts.waUsername, companies.name], q),
        phoneMatches(contacts.phoneKey, q) ?? undefined,
        phoneMatches(contacts.waId, q) ?? undefined,
      ),
    );
  }
  const stage = CONTACT_STAGES.find((s) => s === f.etapa);
  if (stage) conditions.push(eq(contacts.stage, stage));
  if (isUuid(f.etiqueta)) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(contactTags)
          .where(and(eq(contactTags.contactId, contacts.id), eq(contactTags.tagId, f.etiqueta))),
      ),
    );
  }
  if (f.responsable === "nadie") conditions.push(isNull(contacts.ownerId));
  else if (isUuid(f.responsable)) conditions.push(eq(contacts.ownerId, f.responsable));
  return and(...conditions);
}

const lastContact = sql<Date | null>`greatest(${conversations.lastMessageAt}, ${contacts.createdAt})`;

export const listContacts = scoped(async function listContacts(f: ContactFilters, page: number) {
  const where = contactConditions(f);
  const order = f.orden === "nombre" ? asc(contacts.name) : f.orden === "nuevos" ? desc(contacts.createdAt) : desc(lastContact);
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: contacts.id,
        name: contacts.name,
        phone: contacts.phone,
        username: contacts.waUsername,
        email: contacts.email,
        stage: contacts.stage,
        source: contacts.source,
        company: companies.name,
        owner: users.name,
        createdAt: contacts.createdAt,
        lastMessageAt: conversations.lastMessageAt,
      })
      .from(contacts)
      .leftJoin(companies, eq(companies.id, contacts.companyId))
      .leftJoin(users, eq(users.id, contacts.ownerId))
      .leftJoin(conversations, eq(conversations.contactId, contacts.id))
      .where(where)
      .orderBy(order, asc(contacts.id))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(contacts).leftJoin(companies, eq(companies.id, contacts.companyId)).where(where),
  ]);
  const tagRows = rows.length
    ? await db
        .select({ contactId: contactTags.contactId, id: tags.id, name: tags.name, color: tags.color })
        .from(contactTags)
        .innerJoin(tags, eq(tags.id, contactTags.tagId))
        .where(inArray(contactTags.contactId, rows.map((r) => r.id)))
        .orderBy(asc(tags.name))
    : [];
  return {
    total: total!.n,
    rows: rows.map((r) => ({ ...r, tags: tagRows.filter((t) => t.contactId === r.id) })),
  };
});

export const exportContacts = scoped(async function exportContacts(f: ContactFilters) {
  return db
    .select({
      name: contacts.name,
      phone: contacts.phone,
      username: contacts.waUsername,
      email: contacts.email,
      company: companies.name,
      position: contacts.position,
      stage: contacts.stage,
      source: contacts.source,
      city: contacts.city,
      owner: users.name,
      optIn: contacts.marketingOptIn,
      notes: contacts.notes,
      createdAt: contacts.createdAt,
      tags: sql<string>`coalesce((select string_agg(t.name, ', ' order by t.name) from contact_tags ct join tags t on t.id = ct.tag_id where ct.contact_id = ${contacts.id}), '')`,
    })
    .from(contacts)
    .leftJoin(companies, eq(companies.id, contacts.companyId))
    .leftJoin(users, eq(users.id, contacts.ownerId))
    .where(contactConditions(f))
    .orderBy(asc(contacts.name));
});

export const getContact = scoped(async function getContact(id: string) {
  if (!isUuid(id)) return null;
  const row = await db.query.contacts.findFirst({
    where: eq(contacts.id, id),
    with: {
      company: true,
      owner: { columns: { id: true, name: true } },
      tags: { with: { tag: true } },
      conversation: true,
    },
  });
  if (!row) return null;
  const [dealRows, taskRows, quoteRows, history] = await Promise.all([
    dealsOf(eq(deals.contactId, id)),
    tasksOf(and(eq(tasks.contactId, id), isNull(tasks.completedAt))!),
    db.select().from(quotes).where(eq(quotes.contactId, id)).orderBy(desc(quotes.createdAt)),
    historyOf(eq(activities.contactId, id)),
  ]);
  return { ...row, tags: row.tags.map((t) => t.tag), deals: dealRows, tasks: taskRows, quotes: quoteRows, history };
});

export const historyOf = scoped(async (where: SQL) =>
  db
    .select({
      id: activities.id,
      kind: activities.kind,
      body: activities.body,
      createdAt: activities.createdAt,
      userId: activities.userId,
      user: users.name,
    })
    .from(activities)
    .leftJoin(users, eq(users.id, activities.userId))
    .where(where)
    .orderBy(desc(activities.createdAt))
    .limit(200));

/* ------------------------------ Empresas ------------------------------ */

export const listCompanies = scoped(async function listCompanies(q: string | undefined, page: number) {
  const where = q?.trim() ? matches([companies.name, companies.city, companies.industry, companies.taxId], q) : undefined;
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: companies.id,
        name: companies.name,
        industry: companies.industry,
        city: companies.city,
        owner: users.name,
        contacts: sql<number>`(select count(*)::int from contacts c where c.company_id = ${companies.id})`,
        openAmount: sql<number>`(select coalesce(sum(d.amount), 0)::float8 from deals d join pipeline_stages s on s.id = d.stage_id where d.company_id = ${companies.id} and s.kind = 'abierta')`,
        wonAmount: sql<number>`(select coalesce(sum(d.amount), 0)::float8 from deals d join pipeline_stages s on s.id = d.stage_id where d.company_id = ${companies.id} and s.kind = 'ganada')`,
      })
      .from(companies)
      .leftJoin(users, eq(users.id, companies.ownerId))
      .where(where)
      .orderBy(asc(companies.name), asc(companies.id))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ n: count() }).from(companies).where(where),
  ]);
  return { rows, total: total!.n };
});

export const getCompany = scoped(async function getCompany(id: string) {
  if (!isUuid(id)) return null;
  const row = await db.query.companies.findFirst({
    where: eq(companies.id, id),
    with: { owner: { columns: { id: true, name: true } } },
  });
  if (!row) return null;
  const [people, dealRows, quoteRows, history] = await Promise.all([
    db.select().from(contacts).where(eq(contacts.companyId, id)).orderBy(asc(contacts.name)),
    dealsOf(eq(deals.companyId, id)),
    db.select().from(quotes).where(eq(quotes.companyId, id)).orderBy(desc(quotes.createdAt)),
    historyOf(eq(activities.companyId, id)),
  ]);
  return { ...row, contacts: people, deals: dealRows, quotes: quoteRows, history };
});

/* ------------------------------ Negocios ------------------------------ */

const dealsOf = (where: SQL) =>
  db
    .select({
      id: deals.id,
      title: deals.title,
      amount: deals.amount,
      expectedClose: deals.expectedClose,
      stage: pipelineStages.name,
      kind: pipelineStages.kind,
      closedAt: deals.closedAt,
    })
    .from(deals)
    .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
    .where(where)
    .orderBy(sql`${pipelineStages.kind} <> 'abierta'`, desc(deals.updatedAt));

const BOARD_CLOSED_DAYS = 30;

/** Tablero: todos los negocios abiertos y los cerrados en los últimos 30 días. */
export const boardDeals = scoped(async function boardDeals(f: { q?: string; responsable?: string }) {
  const recent = new Date(Date.now() - BOARD_CLOSED_DAYS * 86_400_000);
  const q = f.q?.trim();
  return db
    .select({
      id: deals.id,
      title: deals.title,
      amount: deals.amount,
      stageId: deals.stageId,
      position: deals.position,
      expectedClose: deals.expectedClose,
      stageChangedAt: deals.stageChangedAt,
      contact: contacts.name,
      company: companies.name,
      owner: users.name,
      overdueTasks: sql<number>`(select count(*)::int from tasks t where t.deal_id = ${deals.id} and t.completed_at is null and t.due_at < now())`,
    })
    .from(deals)
    .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
    .leftJoin(contacts, eq(contacts.id, deals.contactId))
    .leftJoin(companies, eq(companies.id, deals.companyId))
    .leftJoin(users, eq(users.id, deals.ownerId))
    .where(
      and(
        or(eq(pipelineStages.kind, "abierta"), gte(deals.closedAt, recent)),
        q ? matches([deals.title, contacts.name, companies.name], q) : undefined,
        f.responsable === "nadie"
          ? isNull(deals.ownerId)
          : isUuid(f.responsable)
            ? eq(deals.ownerId, f.responsable)
            : undefined,
      ),
    )
    .orderBy(asc(deals.position), desc(deals.createdAt));
});
export type BoardDeal = Awaited<ReturnType<typeof boardDeals>>[number];

export const getDeal = scoped(async function getDeal(id: string) {
  if (!isUuid(id)) return null;
  const row = await db.query.deals.findFirst({
    where: eq(deals.id, id),
    with: { contact: true, company: true, stage: true, owner: { columns: { id: true, name: true } } },
  });
  if (!row) return null;
  const [taskRows, quoteRows, history] = await Promise.all([
    tasksOf(and(eq(tasks.dealId, id), isNull(tasks.completedAt))!),
    db.select().from(quotes).where(eq(quotes.dealId, id)).orderBy(desc(quotes.createdAt)),
    historyOf(eq(activities.dealId, id)),
  ]);
  return { ...row, tasks: taskRows, quotes: quoteRows, history };
});

/* ------------------------------ Tareas ------------------------------ */

const tasksOf = (where: SQL, limit = 300) =>
  db
    .select({
      id: tasks.id,
      title: tasks.title,
      description: tasks.description,
      type: tasks.type,
      priority: tasks.priority,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      assigneeId: tasks.assigneeId,
      assignee: users.name,
      contactId: tasks.contactId,
      contact: contacts.name,
      dealId: tasks.dealId,
      deal: deals.title,
    })
    .from(tasks)
    .leftJoin(users, eq(users.id, tasks.assigneeId))
    .leftJoin(contacts, eq(contacts.id, tasks.contactId))
    .leftJoin(deals, eq(deals.id, tasks.dealId))
    .where(where)
    .orderBy(sql`${tasks.dueAt} asc nulls last`, desc(tasks.createdAt))
    .limit(limit);
export type TaskRow = Awaited<ReturnType<typeof tasksOf>>[number];

const mine = (userId: string | null) =>
  userId ? or(eq(tasks.assigneeId, userId), isNull(tasks.assigneeId)) : undefined;

export const pendingTasks = scoped(async (userId: string | null) => tasksOf(and(isNull(tasks.completedAt), mine(userId))!));
export const doneTasks = scoped(async (userId: string | null) =>
  db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(isNotNull(tasks.completedAt), mine(userId)))
    .orderBy(desc(tasks.completedAt))
    .limit(50)
    .then((rows) => (rows.length ? tasksOf(inArray(tasks.id, rows.map((r) => r.id))) : [])));

/* ------------------------------ Productos y cotizaciones ------------------------------ */

export const listProducts = scoped(async (q?: string) =>
  db
    .select()
    .from(products)
    .where(q?.trim() ? matches([products.name, products.sku, products.description], q) : undefined)
    .orderBy(desc(products.active), asc(products.name)));

export const listQuotes = scoped(async function listQuotes(f: { q?: string; estado?: string }, today: string, page: number) {
  const q = f.q?.trim();
  const expired = sql`(${quotes.status} = 'enviada' and ${quotes.validUntil} < ${today}::date)`;
  const byStatus =
    f.estado === "vencida"
      ? expired
      : f.estado === "enviada"
        ? sql`(${quotes.status} = 'enviada' and (${quotes.validUntil} is null or ${quotes.validUntil} >= ${today}::date))`
        : f.estado === "borrador" || f.estado === "aceptada" || f.estado === "rechazada"
          ? eq(quotes.status, f.estado)
          : undefined;
  const where = and(q ? matches([quotes.number, contacts.name, companies.name], q) : undefined, byStatus);
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: quotes.id,
        number: quotes.number,
        status: quotes.status,
        issueDate: quotes.issueDate,
        validUntil: quotes.validUntil,
        total: quotes.total,
        currency: quotes.currency,
        contact: contacts.name,
        company: companies.name,
      })
      .from(quotes)
      .leftJoin(contacts, eq(contacts.id, quotes.contactId))
      .leftJoin(companies, eq(companies.id, quotes.companyId))
      .where(where)
      .orderBy(desc(quotes.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({ n: count() })
      .from(quotes)
      .leftJoin(contacts, eq(contacts.id, quotes.contactId))
      .leftJoin(companies, eq(companies.id, quotes.companyId))
      .where(where),
  ]);
  return { rows, total: total!.n };
});

const quoteWith = {
  contact: true,
  company: true,
  deal: { columns: { id: true, title: true } },
  owner: { columns: { id: true, name: true } },
  items: { orderBy: (item: { position: import("drizzle-orm").AnyColumn }) => asc(item.position) },
} as const;

export const getQuote = scoped(async (id: string) =>
  isUuid(id) ? ((await db.query.quotes.findFirst({ where: eq(quotes.id, id), with: quoteWith })) ?? null) : null);
export const getQuoteByToken = scoped(async (token: string) =>
  (await db.query.quotes.findFirst({ where: eq(quotes.publicToken, token), with: quoteWith })) ?? null);
export type FullQuote = NonNullable<Awaited<ReturnType<typeof getQuote>>>;

/* ------------------------------ Buscador ------------------------------ */

export type SearchHit = { id: string; label: string; detail: string };

export const searchAll = scoped(async function searchAll(q: string, only?: "contactos" | "empresas" | "negocios") {
  const limit = only ? 12 : 6;
  const wants = (kind: string) => !only || only === kind;
  const [people, orgs, sales] = await Promise.all([
    wants("contactos")
      ? db
          .select({ id: contacts.id, label: contacts.name, phone: contacts.phone, company: companies.name })
          .from(contacts)
          .leftJoin(companies, eq(companies.id, contacts.companyId))
          .where(contactConditions({ q }))
          .orderBy(asc(contacts.name))
          .limit(limit)
      : [],
    wants("empresas")
      ? db
          .select({ id: companies.id, label: companies.name, city: companies.city })
          .from(companies)
          .where(q ? matches([companies.name], q) : undefined)
          .orderBy(asc(companies.name))
          .limit(limit)
      : [],
    wants("negocios")
      ? db
          .select({ id: deals.id, label: deals.title, contact: contacts.name, stage: pipelineStages.name })
          .from(deals)
          .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
          .leftJoin(contacts, eq(contacts.id, deals.contactId))
          .where(q ? matches([deals.title, contacts.name], q) : undefined)
          .orderBy(desc(deals.updatedAt))
          .limit(limit)
      : [],
  ]);
  return {
    contactos: people.map((r): SearchHit => ({ id: r.id, label: r.label, detail: [r.company, formatPhone(r.phone)].filter(Boolean).join(" · ") })),
    empresas: orgs.map((r): SearchHit => ({ id: r.id, label: r.label, detail: r.city ?? "" })),
    negocios: sales.map((r): SearchHit => ({ id: r.id, label: r.label, detail: [r.stage, r.contact].filter(Boolean).join(" · ") })),
  };
});

/* ------------------------------ Avisos del menú ------------------------------ */

export const getBadges = scoped(async function getBadges(userId: string) {
  const [[unread], [overdue]] = await Promise.all([
    db
      .select({ n: count() })
      .from(conversations)
      .where(
        and(
          sql`${conversations.unreadCount} > 0`,
          or(eq(conversations.assigneeId, userId), isNull(conversations.assigneeId)),
        ),
      ),
    db
      .select({ n: count() })
      .from(tasks)
      .where(and(isNull(tasks.completedAt), lt(tasks.dueAt, new Date()), eq(tasks.assigneeId, userId))),
  ]);
  return { bandeja: unread!.n, tareas: overdue!.n };
});
