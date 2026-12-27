import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { pipelineStages, settings, type Settings } from "@/db/schema";
import { scoped } from "./tenants";

/** Lee la configuración de la empresa; crea la fila por defecto la primera vez. */
export const loadSettings = scoped(async function loadSettings(): Promise<Settings> {
  const [row] = await db.select().from(settings).where(eq(settings.id, 1));
  if (row) return row;
  await db.insert(settings).values({ id: 1 }).onConflictDoNothing();
  const [created] = await db.select().from(settings).where(eq(settings.id, 1));
  return created!;
});

/** Versión memorizada por petición, para componentes de servidor. */
export const getSettings = cache(loadSettings);

export const DEFAULT_STAGES = [
  { name: "Nuevo", probability: 10, kind: "abierta" },
  { name: "Contactado", probability: 25, kind: "abierta" },
  { name: "Propuesta enviada", probability: 50, kind: "abierta" },
  { name: "Negociación", probability: 75, kind: "abierta" },
  { name: "Ganado", probability: 100, kind: "ganada" },
  { name: "Perdido", probability: 0, kind: "perdida" },
] as const;

export async function ensureStages() {
  const existing = await db.select({ id: pipelineStages.id }).from(pipelineStages).limit(1);
  if (existing.length) return;
  await db.insert(pipelineStages).values(DEFAULT_STAGES.map((s, position) => ({ ...s, position })));
}
