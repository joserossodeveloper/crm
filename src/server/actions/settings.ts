"use server";
import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import {
  companies,
  contacts,
  conversations,
  deals,
  pipelineStages,
  products,
  quickReplies,
  quotes,
  settings,
  tags,
  tasks,
  users,
  waTemplates,
  webhookEvents,
  type BusinessHours,
  type TemplateComponent,
} from "@/db/schema";
import { encrypt, hashPassword } from "@/lib/crypto";
import * as f from "@/lib/fields";
import { COUNTRIES, TAG_COLORS } from "@/lib/labels";
import { WhatsAppClient } from "@/lib/whatsapp/client";
import { WhatsAppError } from "@/lib/whatsapp/errors";
import type { WebhookPayload } from "@/lib/whatsapp/payload";
import { action, UserError } from "../action";
import { revokeSessions } from "../auth";
import { loadSettings } from "../settings";
import { clientFrom, readConfig } from "../whatsapp/config";
import { afterReceive, processEvent } from "../whatsapp/webhook";

const ADMIN = { admin: true };
const refresh = () => revalidatePath("/", "layout");
const update = (patch: Partial<typeof settings.$inferInsert>) =>
  db.update(settings).set(patch).where(eq(settings.id, 1));

/** Convierte los errores de Meta en mensajes para el usuario. */
async function friendly<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (err) {
    if (err instanceof WhatsAppError) throw new UserError(err.message);
    throw err;
  }
}

/* ------------------------------ Empresa ------------------------------ */

export const saveGeneral = action(
  z.object({
    companyName: f.required("Escribe el nombre de la empresa.", 120),
    companyTaxId: f.text(60),
    companyAddress: f.text(300),
    companyEmail: f.email,
    companyPhone: f.text(40),
    country: z.enum(COUNTRIES.map((c) => c.code), "Elige un país."),
    currency: z.string().regex(/^[A-Z]{3}$/, "Moneda no válida."),
    timezone: z.string().refine((tz) => {
      try {
        new Intl.DateTimeFormat("es", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Zona horaria no válida."),
    quotePrefix: z.string().trim().max(12, "Máximo 12 caracteres."),
    taxName: f.required("Escribe el nombre del impuesto.", 20),
    taxRate: f.amount(100),
    quoteTerms: f.text(5000),
  }),
  async (v) => {
    await update(v);
    refresh();
    return { message: "Datos guardados." };
  },
  ADMIN,
);

/* ------------------------------ WhatsApp ------------------------------ */

const digits = (message: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{5,25}$/, message);

export const connectWhatsApp = action(
  z.object({
    phoneNumberId: digits("Es un número largo, distinto del teléfono. Cópialo de Meta."),
    wabaId: digits("Es un número largo. Cópialo de Meta."),
    accessToken: f.text(1000),
    appSecret: z
      .string()
      .trim()
      .regex(/^([0-9a-f]{32})?$/i, "Son 32 letras y números. Cópiala en Configuración de la app > Básica."),
  }),
  async (v) => {
    const current = await loadSettings();
    const saved = readConfig(current);
    const accessToken = v.accessToken ?? saved.accessToken;
    if (!accessToken) throw new UserError("Falta el token de acceso.", { accessToken: "Pega el token." });
    if (!v.appSecret && !saved.appSecret) {
      throw new UserError("Falta la clave secreta de la app.", { appSecret: "Pega la clave." });
    }
    // Se comprueba con Meta antes de guardar, para no dejar una conexión rota.
    const client = new WhatsAppClient({
      phoneNumberId: v.phoneNumberId,
      wabaId: v.wabaId,
      accessToken,
      apiVersion: saved.apiVersion,
    });
    const phone = await friendly(client.phoneInfo());
    const numbers = await friendly(client.phoneNumberIds());
    if (!numbers.includes(v.phoneNumberId)) {
      throw new UserError("Ese número no pertenece a la cuenta de WhatsApp Business indicada.", {
        wabaId: "No coincide con el número.",
      });
    }
    await friendly(client.subscribeApp());

    const firstTime = !saved.accessToken || !saved.phoneNumberId;
    await update({
      waPhoneNumberId: v.phoneNumberId,
      waWabaId: v.wabaId,
      ...(v.accessToken && { waAccessTokenEnc: encrypt(v.accessToken) }),
      ...(v.appSecret && { waAppSecretEnc: encrypt(v.appSecret) }),
      waDisplayPhone: phone.display_phone_number,
      waVerifiedName: phone.verified_name ?? null,
      waConnectedAt: new Date(),
    });
    if (firstTime) {
      // Los mensajes de prueba no abren la ventana real de 24 horas de WhatsApp.
      await db.update(conversations).set({
        lastInboundAt: sql`(select max(m.created_at) from messages m where m.conversation_id = ${conversations.id} and m.direction = 'in' and not m.is_simulated)`,
      });
      await db.delete(waTemplates).where(eq(waTemplates.isDemo, true));
    }
    const total = await importTemplates(client).catch(() => null);
    refresh();
    return {
      message: `Conectado con ${phone.display_phone_number}.${total ? ` Se importaron ${total} plantillas.` : ""}`,
    };
  },
  ADMIN,
);

export const disconnectWhatsApp = action(
  z.object({}),
  async () => {
    await update({ waAccessTokenEnc: null, waPhoneNumberId: null, waDisplayPhone: null, waVerifiedName: null, waConnectedAt: null });
    refresh();
    return { message: "WhatsApp desconectado. Tus conversaciones siguen guardadas." };
  },
  ADMIN,
);

export const registerNumber = action(
  z.object({ pin: z.string().trim().regex(/^\d{6}$/, "El PIN tiene 6 números.") }),
  async ({ pin }) => {
    const client = clientFrom(readConfig(await loadSettings()));
    if (!client) throw new UserError("Primero conecta WhatsApp.");
    await friendly(client.register(pin));
    return { message: "Número registrado. Guarda el PIN: Meta lo pedirá si cambias de sistema." };
  },
  ADMIN,
);

export const reprocessEvent = action(
  z.object({ id: f.id }),
  async ({ id }) => {
    const [event] = await db.select().from(webhookEvents).where(eq(webhookEvents.id, id));
    if (!event) throw new UserError("El aviso ya no está guardado.");
    const outcome = await processEvent(id, event.payload as WebhookPayload);
    await afterReceive(outcome.received);
    refresh();
    if (outcome.errors.length) throw new UserError(`Volvió a fallar: ${outcome.errors[0]}`);
    return { message: `Procesado: ${outcome.summary}.` };
  },
  ADMIN,
);

const hour = z.string().regex(/^\d{2}:\d{2}$/, "Hora no válida.");
export const saveAutomations = action(
  z.object({
    autoAssign: z.boolean(),
    autoCreateDeal: z.boolean(),
    welcomeEnabled: z.boolean(),
    welcomeMessage: f.text(1000),
    awayEnabled: z.boolean(),
    awayMessage: f.text(1000),
    businessHours: z.record(z.string().regex(/^[0-6]$/), z.object({ from: hour, to: hour }).nullable()),
  }),
  async (v) => {
    if (v.welcomeEnabled && !v.welcomeMessage) throw new UserError("Escribe el mensaje de bienvenida.");
    if (v.awayEnabled && !v.awayMessage) throw new UserError("Escribe el mensaje fuera de horario.");
    if (Object.values(v.businessHours).some((h) => h && h.from >= h.to)) {
      throw new UserError("En el horario, la hora de cierre debe ser posterior a la de apertura.");
    }
    await update({ ...v, businessHours: v.businessHours as BusinessHours });
    refresh();
    return { message: "Automatizaciones guardadas." };
  },
  ADMIN,
);

/* ------------------------------ Plantillas ------------------------------ */

async function importTemplates(client: WhatsAppClient): Promise<number> {
  const remote = await client.templates();
  for (const t of remote) {
    const values = {
      waTemplateId: t.id,
      category: t.category,
      status: t.status,
      parameterFormat: t.parameter_format ?? "POSITIONAL",
      rejectedReason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null,
      components: t.components ?? [],
      isDemo: false,
    };
    await db
      .insert(waTemplates)
      .values({ ...values, name: t.name, language: t.language })
      .onConflictDoUpdate({ target: [waTemplates.name, waTemplates.language], set: values });
  }
  // Las que ya no existen en Meta dejan de mostrarse.
  const known = new Set(remote.map((t) => `${t.name}|${t.language}`));
  for (const local of await db.select().from(waTemplates)) {
    if (!known.has(`${local.name}|${local.language}`)) await db.delete(waTemplates).where(eq(waTemplates.id, local.id));
  }
  return remote.length;
}

export const syncTemplates = action(z.object({}), async () => {
  const client = clientFrom(readConfig(await loadSettings()));
  if (!client) throw new UserError("Conecta WhatsApp para traer tus plantillas de Meta.");
  const total = await friendly(importTemplates(client));
  refresh();
  return { message: total === 1 ? "1 plantilla actualizada." : `${total} plantillas actualizadas.` };
});

export const createTemplate = action(
  z.object({
    name: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{1,100}$/, "Usa solo minúsculas, números y guion bajo, por ejemplo: recordatorio_cita."),
    language: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2,3})?$/),
    category: z.enum(["UTILITY", "MARKETING"]),
    header: f.text(60),
    body: f.required("Escribe el mensaje.", 1024),
    footer: f.text(60),
    buttons: z.array(z.string().trim().max(25, "Cada botón admite máximo 25 caracteres.")).max(3),
    examples: z.array(z.string().trim().max(200)),
  }),
  async (v) => {
    const variables = [...new Set([...v.body.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!))];
    if (variables.some((name, i) => name !== String(i + 1))) {
      throw new UserError("Numera las variables en orden: {{1}}, {{2}}, {{3}}…");
    }
    if (/^\s*\{\{/.test(v.body) || /\}\}\s*$/.test(v.body)) {
      throw new UserError("Meta no permite que el mensaje empiece o termine con una variable. Agrega texto antes o después.");
    }
    if (variables.some((_, i) => !v.examples[i])) {
      throw new UserError("Escribe un ejemplo para cada variable: Meta lo pide para revisar la plantilla.");
    }
    if (v.header && /\{\{/.test(v.header)) throw new UserError("El título no puede llevar variables.");
    const buttons = v.buttons.filter(Boolean);
    const components: TemplateComponent[] = [
      ...(v.header ? [{ type: "HEADER", format: "TEXT", text: v.header }] : []),
      {
        type: "BODY",
        text: v.body,
        ...(variables.length && { example: { body_text: [v.examples.slice(0, variables.length)] } }),
      },
      ...(v.footer ? [{ type: "FOOTER", text: v.footer }] : []),
      ...(buttons.length ? [{ type: "BUTTONS", buttons: buttons.map((text) => ({ type: "QUICK_REPLY", text })) }] : []),
    ];
    const [taken] = await db
      .select({ id: waTemplates.id })
      .from(waTemplates)
      .where(and(eq(waTemplates.name, v.name), eq(waTemplates.language, v.language)));
    if (taken) throw new UserError("Ya existe una plantilla con ese nombre e idioma.", { name: "Usa otro nombre." });

    const client = clientFrom(readConfig(await loadSettings()));
    const base = { name: v.name, language: v.language, category: v.category, components };
    if (!client) {
      // En simulación se aprueba sola, para poder probar el envío.
      await db.insert(waTemplates).values({ ...base, status: "APPROVED", isDemo: true });
      refresh();
      return { message: "Plantilla de prueba creada. Al conectar WhatsApp tendrás que crearla de nuevo en Meta." };
    }
    const created = await friendly(client.createTemplate(base));
    await db
      .insert(waTemplates)
      .values({ ...base, waTemplateId: created.id, status: created.status, category: created.category ?? v.category });
    refresh();
    return { message: "Plantilla enviada a Meta para su aprobación." };
  },
  ADMIN,
);

export const saveQuickReply = action(
  z.object({
    id: f.optionalId,
    shortcut: z
      .string()
      .trim()
      .toLowerCase()
      .transform((s) => s.replace(/^\/+/, ""))
      .pipe(z.string().regex(/^[\p{L}\p{N}_-]{1,30}$/u, "Una sola palabra, por ejemplo: precios.")),
    body: f.required("Escribe la respuesta.", 4096),
  }),
  async ({ id, ...v }) => {
    const [taken] = await db
      .select({ id: quickReplies.id })
      .from(quickReplies)
      .where(and(eq(quickReplies.shortcut, v.shortcut), id ? ne(quickReplies.id, id) : undefined));
    if (taken) throw new UserError("Ese atajo ya existe.", { shortcut: "Usa otro atajo." });
    if (id) await db.update(quickReplies).set(v).where(eq(quickReplies.id, id));
    else await db.insert(quickReplies).values(v);
    refresh();
    return { message: "Respuesta guardada." };
  },
);

export const deleteQuickReply = action(z.object({ id: f.id }), async ({ id }) => {
  await db.delete(quickReplies).where(eq(quickReplies.id, id));
  refresh();
});

/* ------------------------------ Embudo y etiquetas ------------------------------ */

export const saveStage = action(
  z.object({
    id: f.optionalId,
    name: f.required("Escribe el nombre de la etapa.", 60),
    probability: z.coerce.number().int().min(0).max(100, "Entre 0 y 100."),
  }),
  async ({ id, name, probability }) => {
    await db.transaction(async (tx) => {
      if (id) {
        const [stage] = await tx.select().from(pipelineStages).where(eq(pipelineStages.id, id));
        // Las etapas de cierre siempre valen 100 % o 0 %.
        const set = stage?.kind === "abierta" ? { name, probability } : { name };
        await tx.update(pipelineStages).set(set).where(eq(pipelineStages.id, id));
        return;
      }
      const all = await tx.select().from(pipelineStages).orderBy(asc(pipelineStages.position));
      const position = all.filter((s) => s.kind === "abierta").length;
      await tx
        .update(pipelineStages)
        .set({ position: sql`${pipelineStages.position} + 1` })
        .where(sql`${pipelineStages.position} >= ${position}`);
      await tx.insert(pipelineStages).values({ name, probability, position, kind: "abierta" });
    });
    refresh();
    return { message: "Etapa guardada." };
  },
  ADMIN,
);

export const moveStage = action(
  z.object({ id: f.id, direction: z.union([z.literal(-1), z.literal(1)]) }),
  async ({ id, direction }) => {
    await db.transaction(async (tx) => {
      const all = await tx.select().from(pipelineStages).orderBy(asc(pipelineStages.position));
      const i = all.findIndex((s) => s.id === id);
      const other = all[i + direction];
      if (i < 0 || !other || all[i]!.kind !== "abierta" || other.kind !== "abierta") return;
      [all[i], all[i + direction]] = [other, all[i]!];
      for (const [position, stage] of all.entries()) {
        await tx.update(pipelineStages).set({ position }).where(eq(pipelineStages.id, stage.id));
      }
    });
    refresh();
  },
  ADMIN,
);

export const deleteStage = action(
  z.object({ id: f.id }),
  async ({ id }) => {
    const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.id, id));
    if (!stage) return;
    if (stage.kind !== "abierta") throw new UserError("Las etapas de cierre no se pueden borrar, solo renombrar.");
    const [used] = await db.select({ n: count() }).from(deals).where(eq(deals.stageId, id));
    if (used!.n) throw new UserError(`Hay ${used!.n} negocios en esta etapa. Muévelos antes de borrarla.`);
    const [open] = await db.select({ n: count() }).from(pipelineStages).where(eq(pipelineStages.kind, "abierta"));
    if (open!.n <= 1) throw new UserError("El embudo necesita al menos una etapa abierta.");
    await db.delete(pipelineStages).where(eq(pipelineStages.id, id));
    refresh();
    return { message: "Etapa eliminada." };
  },
  ADMIN,
);

export const saveTag = action(
  z.object({ id: f.optionalId, name: f.required("Escribe el nombre.", 40), color: z.enum(TAG_COLORS) }),
  async ({ id, ...v }) => {
    const [taken] = await db
      .select({ id: tags.id })
      .from(tags)
      .where(and(sql`lower(${tags.name}) = lower(${v.name})`, id ? ne(tags.id, id) : undefined));
    if (taken) throw new UserError("Esa etiqueta ya existe.", { name: "Usa otro nombre." });
    if (id) await db.update(tags).set(v).where(eq(tags.id, id));
    else await db.insert(tags).values(v);
    refresh();
    return { message: "Etiqueta guardada." };
  },
);

export const deleteTag = action(
  z.object({ id: f.id }),
  async ({ id }) => {
    await db.delete(tags).where(eq(tags.id, id));
    refresh();
    return { message: "Etiqueta eliminada." };
  },
  ADMIN,
);

/* ------------------------------ Equipo ------------------------------ */

export const saveUser = action(
  z.object({
    id: f.optionalId,
    name: f.required("Escribe el nombre.", 120),
    email: f.requiredEmail,
    role: z.enum(["admin", "vendedor"]),
    active: f.checkbox,
    password: z.union([z.literal(""), f.password], "La contraseña debe tener al menos 8 caracteres.").optional(),
  }),
  async ({ id, password, ...v }, me) => {
    if (!id && !password) throw new UserError("Escribe una contraseña inicial.", { password: "Mínimo 8 caracteres." });
    const [taken] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, v.email), id ? ne(users.id, id) : undefined));
    if (taken) throw new UserError("Ese correo ya lo usa otra persona del equipo.", { email: "Ya está en uso." });
    if (!id) {
      await db.insert(users).values({ ...v, active: true, passwordHash: await hashPassword(password!) });
      refresh();
      return { message: `${v.name} ya puede entrar con su correo y la contraseña que escribiste.` };
    }
    const [target] = await db.select({ isSupport: users.isSupport }).from(users).where(eq(users.id, id));
    if (!target || target.isSupport) throw new UserError("Ese usuario no se puede editar.");
    if (id === me.id && (!v.active || v.role !== "admin")) {
      throw new UserError("No puedes quitarte a ti mismo el acceso de administrador.");
    }
    await db
      .update(users)
      .set({ ...v, ...(password && { passwordHash: await hashPassword(password) }) })
      .where(eq(users.id, id));
    if (!v.active || password) await revokeSessions(id, id === me.id);
    refresh();
    return { message: "Usuario guardado." };
  },
  ADMIN,
);

/* ------------------------------ Datos de ejemplo ------------------------------ */

export const removeDemoData = action(
  z.object({}),
  async () => {
    await db.transaction(async (tx) => {
      for (const table of [quotes, tasks, deals, contacts, companies, products, waTemplates]) {
        await tx.delete(table).where(eq(table.isDemo, true));
      }
    });
    refresh();
    return { message: "Se borraron los datos de ejemplo." };
  },
  ADMIN,
);
