import "server-only";
import { type AnyColumn, sql, type SQL } from "drizzle-orm";

const ACCENTS = "áàäâãéèëêíìïîóòöôõúùüûñç";
const PLAIN = "aaaaaeeeeiiiiooooouuuunc";

/** Texto en minúsculas y sin acentos, para que "Pérez" y "perez" coincidan. */
export const fold = (value: AnyColumn | SQL): SQL => sql`translate(lower(coalesce(${value}, '')), ${ACCENTS}, ${PLAIN})`;

export function matches(columns: (AnyColumn | SQL)[], query: string): SQL {
  const term = `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
  const conditions = columns.map((c) => sql`${fold(c)} like ${fold(sql`${term}::text`)}`);
  return sql`(${sql.join(conditions, sql` or `)})`;
}

/** Condición para buscar un teléfono escrito con espacios o guiones. Null si no parece un número. */
export function phoneMatches(column: AnyColumn, query: string): SQL | null {
  const digits = query.replace(/\D/g, "");
  return digits.length >= 4 && /^[\d\s()+.-]+$/.test(query.trim()) ? sql`${column} like ${`%${digits}%`}` : null;
}
