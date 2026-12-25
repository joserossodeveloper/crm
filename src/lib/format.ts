export type Region = { currency: string; country: string; timezone: string };

const locale = (country: string) => `es-${country}`;

export function money(amount: number, region: Pick<Region, "currency" | "country">, compact = false): string {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat(locale(region.country), {
    style: "currency",
    currency: region.currency,
    currencyDisplay: "narrowSymbol",
    ...(compact && Math.abs(amount) >= 10_000
      ? { notation: "compact", maximumFractionDigits: 1, minimumFractionDigits: 0 }
      : { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }),
  }).format(amount);
}

export const number = (n: number, country = "MX") => new Intl.NumberFormat(locale(country)).format(n);
export const percent = (ratio: number) => `${Math.round(ratio * 100)} %`;

type DateInput = Date | string | null | undefined;
const toDate = (d: DateInput) => (d ? new Date(d) : null);

function fmt(d: DateInput, timeZone: string, options: Intl.DateTimeFormatOptions) {
  const date = toDate(d);
  return date ? new Intl.DateTimeFormat("es", { timeZone, ...options }).format(date) : "";
}

export const formatDate = (d: DateInput, tz: string) =>
  fmt(d, tz, { day: "numeric", month: "short", year: "numeric" });
export const formatDateTime = (d: DateInput, tz: string) =>
  fmt(d, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const formatTime = (d: DateInput, tz: string) =>
  fmt(d, tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Fechas sin hora ("2026-12-25"): se muestran tal cual, sin mover de día por la zona horaria. */
export const formatDay = (iso: string | null | undefined) => (iso ? formatDate(`${iso}T12:00:00Z`, "UTC") : "");

/** Fecha local "YYYY-MM-DD" en la zona indicada. */
export function isoDay(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "Hoy", "Ayer" o la fecha. */
export function dayLabel(d: DateInput, tz: string, now = new Date()): string {
  const date = toDate(d);
  if (!date) return "";
  const day = isoDay(date, tz);
  const today = isoDay(now, tz);
  if (day === today) return "Hoy";
  if (day === addDays(today, -1)) return "Ayer";
  if (day === addDays(today, 1)) return "Mañana";
  return fmt(date, tz, { day: "numeric", month: "long", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) });
}

/** Hora si es de hoy; si no, el día. Para listas compactas. */
export function shortWhen(d: DateInput, tz: string, now = new Date()): string {
  const label = dayLabel(d, tz, now);
  if (label === "Hoy") return formatTime(d, tz);
  return label === "Ayer" ? label : fmt(d, tz, { day: "numeric", month: "short" });
}

export function timeAgo(d: DateInput, now = new Date()): string {
  const date = toDate(d);
  if (!date) return "";
  const min = Math.round((now.getTime() - date.getTime()) / 60_000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  if (min < 1440) return `hace ${Math.floor(min / 60)} h`;
  const days = Math.floor(min / 1440);
  if (days < 30) return `hace ${days} ${days === 1 ? "día" : "días"}`;
  const months = Math.floor(days / 30);
  if (months < 12) return `hace ${months} ${months === 1 ? "mes" : "meses"}`;
  const years = Math.floor(days / 365) || 1;
  return `hace ${years} ${years === 1 ? "año" : "años"}`;
}

/** Desfase de la zona (en minutos) en un instante dado. */
function offsetMinutes(date: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(date)
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const local = Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!);
  return Math.round((local - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** Interpreta "YYYY-MM-DDTHH:mm" como hora local de la zona indicada. */
export function fromLocalInput(value: string, timeZone: string): Date {
  const guess = new Date(`${value.length === 10 ? `${value}T00:00` : value}:00Z`);
  const first = new Date(guess.getTime() - offsetMinutes(guess, timeZone) * 60_000);
  return new Date(guess.getTime() - offsetMinutes(first, timeZone) * 60_000);
}

/** Valor para un <input type="datetime-local"> en la zona indicada. */
export function toLocalInput(d: DateInput, timeZone: string): string {
  const date = toDate(d);
  return date ? `${isoDay(date, timeZone)}T${formatTimeEn(date, timeZone)}` : "";
}
const formatTimeEn = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

export const startOfDay = (iso: string, tz: string) => fromLocalInput(`${iso}T00:00`, tz);

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? (parts[parts.length - 1]![0] ?? "") : "")).toUpperCase();
}
