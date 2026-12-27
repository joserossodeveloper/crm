import "server-only";
import { and, asc, count, desc, eq, gte, inArray, or, type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contacts, conversations, deals, messages, pipelineStages, users } from "@/db/schema";
import { addDays, isoDay, startOfDay } from "@/lib/format";
import { scoped } from "../tenants";

const sum = (value: SQL) => sql<number>`coalesce(sum(${value}), 0)::float8`;
const won = eq(pipelineStages.kind, "ganada");
const lost = eq(pipelineStages.kind, "perdida");

/* ------------------------------ Periodos ------------------------------ */

export type Unit = "dia" | "semana" | "mes";
export type Bucket = { key: string; label: string; tick: string };

const monthKey = (iso: string) => `${iso.slice(0, 7)}-01`;
const weekKey = (iso: string) => addDays(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));
const nextMonth = (key: string) => monthKey(addDays(key, 32));
const monthsBack = (key: string, n: number): string => (n ? monthsBack(monthKey(addDays(key, -1)), n - 1) : key);

const show = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es", { timeZone: "UTC", ...options }).format(new Date(`${iso}T12:00:00Z`));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Todos los días, semanas o meses entre dos fechas, incluidos los que no tuvieron movimiento. */
export function bucketsBetween(from: string, to: string, unit: Unit): Bucket[] {
  const list: Bucket[] = [];
  let key = unit === "mes" ? monthKey(from) : unit === "semana" ? weekKey(from) : from;
  while (key <= to) {
    const day = show(key, { day: "numeric", month: "short" });
    list.push({
      key,
      label:
        unit === "mes"
          ? capital(show(key, { month: "long", year: "numeric" }))
          : unit === "semana"
            ? `Semana del ${day}`
            : capital(show(key, { weekday: "long", day: "numeric", month: "short" })),
      tick: unit === "mes" ? show(key, { month: "short" }) : day,
    });
    key = unit === "mes" ? nextMonth(key) : addDays(key, unit === "semana" ? 7 : 1);
  }
  return list;
}

const TRUNC = { dia: "day", semana: "week", mes: "month" } as const;
const bucketOf = (column: SQL, unit: Unit, tz: string) =>
  sql<string>`to_char(date_trunc(${sql.raw(`'${TRUNC[unit]}'`)}, ${column} at time zone ${tz}), 'YYYY-MM-DD')`;

async function wonByBucket(from: Date, unit: Unit, tz: string) {
  const bucket = bucketOf(sql`${deals.closedAt}`, unit, tz).as("bucket");
  const inner = db
    .select({ bucket, amount: deals.amount })
    .from(deals)
    .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
    .where(and(won, gte(deals.closedAt, from)))
    .as("ganados");
  const rows = await db
    .select({ bucket: inner.bucket, amount: sum(sql`${inner.amount}`), n: count() })
    .from(inner)
    .groupBy(inner.bucket);
  return new Map(rows.map((r) => [r.bucket, r]));
}

/* ------------------------------ Inicio ------------------------------ */

const CLOSE_RATE_DAYS = 90;
const MONTHS_SHOWN = 6;

export const dashboard = scoped(async function dashboard(tz: string, userId: string) {
  const today = isoDay(new Date(), tz);
  const month = monthKey(today);
  const first = monthsBack(month, MONTHS_SHOWN - 1);
  const since = startOfDay(addDays(today, -CLOSE_RATE_DAYS), tz);
  const waitingWhere = and(eq(conversations.status, "abierta"), eq(conversations.lastDirection, "in"));

  const [byMonth, stages, [closed], [waiting], waitingList, recent] = await Promise.all([
    wonByBucket(startOfDay(first, tz), "mes", tz),
    db
      .select({
        id: pipelineStages.id,
        name: pipelineStages.name,
        n: count(deals.id),
        amount: sum(sql`${deals.amount}`),
        forecast: sum(sql`${deals.amount} * ${pipelineStages.probability} / 100`),
      })
      .from(pipelineStages)
      .leftJoin(deals, eq(deals.stageId, pipelineStages.id))
      .where(eq(pipelineStages.kind, "abierta"))
      .groupBy(pipelineStages.id)
      .orderBy(asc(pipelineStages.position)),
    db
      .select({
        won: sql<number>`count(*) filter (where ${won})::int`,
        total: count(),
      })
      .from(deals)
      .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
      .where(and(gte(deals.closedAt, since), or(won, lost))),
    db.select({ n: count() }).from(conversations).where(waitingWhere),
    db
      .select({
        id: conversations.id,
        name: contacts.name,
        preview: conversations.lastPreview,
        since: conversations.lastMessageAt,
        mine: sql<boolean>`${conversations.assigneeId} = ${userId}`,
      })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(waitingWhere)
      .orderBy(asc(conversations.lastMessageAt))
      .limit(5),
    db
      .select({
        id: activities.id,
        kind: activities.kind,
        body: activities.body,
        createdAt: activities.createdAt,
        user: users.name,
        contactId: activities.contactId,
        contact: contacts.name,
        dealId: activities.dealId,
        deal: deals.title,
        companyId: activities.companyId,
        company: companies.name,
      })
      .from(activities)
      .leftJoin(users, eq(users.id, activities.userId))
      .leftJoin(contacts, eq(contacts.id, activities.contactId))
      .leftJoin(deals, eq(deals.id, activities.dealId))
      .leftJoin(companies, eq(companies.id, activities.companyId))
      .orderBy(desc(activities.createdAt))
      .limit(7),
  ]);

  return {
    months: bucketsBetween(first, today, "mes").map((b) => ({
      ...b,
      amount: byMonth.get(b.key)?.amount ?? 0,
      n: byMonth.get(b.key)?.n ?? 0,
    })),
    stages,
    closeRate: closed!.total ? closed!.won / closed!.total : null,
    closedCount: closed!.total,
    waiting: waiting!.n,
    waitingList,
    recent,
  };
});

/* ------------------------------ Reportes ------------------------------ */

export const RANGES = {
  "30": { label: "Últimos 30 días", days: 30, unit: "dia" },
  "90": { label: "Últimos 90 días", days: 90, unit: "semana" },
  "365": { label: "Últimos 12 meses", days: 365, unit: "mes" },
} as const satisfies Record<string, { label: string; days: number; unit: Unit }>;
export type RangeKey = keyof typeof RANGES;

export const report = scoped(async function report(key: RangeKey, tz: string) {
  const { days, unit } = RANGES[key];
  const today = isoDay(new Date(), tz);
  const start = addDays(today, 1 - days);
  // Las semanas y los meses empiezan completos, para que la primera columna sea comparable.
  const from = unit === "mes" ? monthsBack(monthKey(today), 11) : unit === "semana" ? weekKey(start) : start;
  const since = startOfDay(from, tz);
  const buckets = bucketsBetween(from, today, unit);
  const closedInRange = and(gte(deals.closedAt, since), or(won, lost));

  const [wonRows, team, sources, wonBySource, reasons, [newContacts], chat, [response], sentBy] = await Promise.all([
    wonByBucket(since, unit, tz),
    db
      .select({
        id: deals.ownerId,
        name: users.name,
        won: sql<number>`count(*) filter (where ${won})::int`,
        lost: sql<number>`count(*) filter (where ${lost})::int`,
        amount: sql<number>`coalesce(sum(${deals.amount}) filter (where ${won}), 0)::float8`,
      })
      .from(deals)
      .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
      .leftJoin(users, eq(users.id, deals.ownerId))
      .where(closedInRange)
      .groupBy(deals.ownerId, users.name)
      .orderBy(desc(sql`coalesce(sum(${deals.amount}) filter (where ${won}), 0)`)),
    db
      .select({ source: contacts.source, n: count() })
      .from(contacts)
      .where(gte(contacts.createdAt, since))
      .groupBy(contacts.source)
      .orderBy(desc(count())),
    db
      .select({ source: contacts.source, amount: sum(sql`${deals.amount}`), n: count() })
      .from(deals)
      .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
      .innerJoin(contacts, eq(contacts.id, deals.contactId))
      .where(and(won, gte(deals.closedAt, since)))
      .groupBy(contacts.source),
    db
      .select({ reason: deals.lostReason, n: count(), amount: sum(sql`${deals.amount}`) })
      .from(deals)
      .innerJoin(pipelineStages, eq(pipelineStages.id, deals.stageId))
      .where(and(lost, gte(deals.closedAt, since)))
      .groupBy(deals.lostReason)
      .orderBy(desc(count())),
    db.select({ n: count() }).from(contacts).where(gte(contacts.createdAt, since)),
    messagesByBucket(since, unit, tz),
    responseTime(since),
    db
      .select({ id: messages.userId, name: users.name, n: count() })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.userId))
      .where(and(eq(messages.direction, "out"), gte(messages.createdAt, since)))
      .groupBy(messages.userId, users.name),
  ]);

  const wonCount = team.reduce((n, r) => n + r.won, 0);
  const lostCount = team.reduce((n, r) => n + r.lost, 0);
  const revenue = team.reduce((n, r) => n + r.amount, 0);
  const sent = new Map(sentBy.map((r) => [r.id, r]));
  const people = team.map((r) => ({ ...r, name: r.name ?? "Sin responsable", messages: (r.id && sent.get(r.id)?.n) || 0 }));
  for (const r of sentBy) {
    if (!team.some((p) => p.id === r.id)) people.push({ id: r.id, name: r.name, won: 0, lost: 0, amount: 0, messages: r.n });
  }

  const allSources = new Set([...sources.map((s) => s.source), ...wonBySource.map((s) => s.source)]);
  return {
    from,
    revenue,
    wonCount,
    lostCount,
    closeRate: wonCount + lostCount ? wonCount / (wonCount + lostCount) : null,
    averageSale: wonCount ? revenue / wonCount : null,
    newContacts: newContacts!.n,
    sales: buckets.map((b) => ({ ...b, amount: wonRows.get(b.key)?.amount ?? 0, n: wonRows.get(b.key)?.n ?? 0 })),
    team: people,
    sources: [...allSources]
      .map((source) => ({
        name: source ?? "Sin origen",
        contacts: sources.find((s) => s.source === source)?.n ?? 0,
        amount: wonBySource.find((s) => s.source === source)?.amount ?? 0,
      }))
      .sort((a, b) => b.contacts - a.contacts || b.amount - a.amount),
    reasons: reasons.map((r) => ({ ...r, reason: r.reason ?? "Sin motivo" })),
    chat: buckets.map((b) => ({ ...b, in: chat.get(b.key)?.in ?? 0, out: chat.get(b.key)?.out ?? 0 })),
    /** Mediana, en minutos, desde que el cliente escribe hasta que una persona del equipo contesta. */
    responseMinutes: response?.minutes ?? null,
    responseCount: response?.n ?? 0,
  };
});

async function messagesByBucket(since: Date, unit: Unit, tz: string) {
  const bucket = bucketOf(sql`${messages.createdAt}`, unit, tz).as("bucket");
  const inner = db
    .select({ bucket, direction: messages.direction })
    .from(messages)
    .where(and(gte(messages.createdAt, since), inArray(messages.direction, ["in", "out"])))
    .as("mensajes");
  const rows = await db
    .select({
      bucket: inner.bucket,
      in: sql<number>`count(*) filter (where ${inner.direction} = 'in')::int`,
      out: sql<number>`count(*) filter (where ${inner.direction} = 'out')::int`,
    })
    .from(inner)
    .groupBy(inner.bucket);
  return new Map(rows.map((r) => [r.bucket, r]));
}

/**
 * Un cliente puede escribir varios mensajes seguidos: el reloj empieza en el primero.
 * No cuentan las respuestas automáticas ni los envíos fallidos.
 */
async function responseTime(since: Date) {
  const result = await db.execute(sql`
    with hilo as (
      select conversation_id, direction, created_at,
        lag(direction) over (partition by conversation_id order by created_at, id) as anterior
      from messages
      where direction in ('in', 'out') and not is_auto and status <> 'fallido'
    ), esperas as (
      select h.created_at as inicio,
        (select min(r.created_at) from hilo r
          where r.conversation_id = h.conversation_id and r.direction = 'out' and r.created_at > h.created_at) as fin
      from hilo h
      where h.direction = 'in' and h.anterior is distinct from 'in' and h.created_at >= ${since.toISOString()}::timestamptz
    )
    select (percentile_cont(0.5) within group (order by extract(epoch from fin - inicio)) / 60)::float8 as minutes,
      count(fin)::int as n
    from esperas where fin is not null`);
  return (result as unknown as { rows: { minutes: number | null; n: number }[] }).rows;
}
