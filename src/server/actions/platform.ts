"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { platformDb } from "@/db";
import { admins } from "@/db/platform";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import * as f from "@/lib/fields";
import { COUNTRIES } from "@/lib/labels";
import { isSlug } from "@/lib/slug";
import { type ActionResult, runAction, UserError } from "../action";
import { clearAttempts, recordFailedAttempt, tooManyAttempts } from "../attempts";
import {
  createAdminSession,
  currentAdmin,
  destroyAdminSession,
  type PlatformAdmin,
  revokeAdminSessions,
} from "../auth";
import { adminAccount, createFirstAdmin } from "../first-admin";
import * as provision from "../provision";
import { tenantById } from "../tenants";

type Output = { message?: string; data?: unknown; redirectTo?: string } | void;

/** Acción del panel: exige una sesión de administrador de la plataforma. */
function platformAction<S extends z.ZodType>(schema: S, handler: (input: z.output<S>, admin: PlatformAdmin) => Promise<Output>) {
  return async (input: z.input<S> | FormData): Promise<ActionResult> => {
    const admin = await currentAdmin();
    if (!admin) return { ok: false, error: "Tu sesión terminó. Vuelve a entrar para continuar." };
    return runAction(schema, input, (value) => handler(value, admin));
  };
}

const refresh = () => revalidatePath("/admin", "layout");
const slug = z
  .string()
  .trim()
  .toLowerCase()
  .refine(isSlug, "Usa de 2 a 40 letras sin acentos, números o guiones. Algunas palabras están reservadas.");

/* ------------------------------ Acceso ------------------------------ */

/** Primer arranque: crea a quien administra la plataforma. Solo funciona si todavía no hay nadie. */
export async function setup(input: FormData): Promise<ActionResult> {
  return runAction(adminAccount, input, async (v) => {
    const id = await createFirstAdmin(v);
    if (!id) throw new UserError("La plataforma ya está configurada. Entra con tu correo y contraseña.");
    await createAdminSession(id);
    return { redirectTo: "/admin" };
  });
}

const DUMMY_HASH = `scrypt:${Buffer.alloc(16).toString("base64")}:${Buffer.alloc(64).toString("base64")}`;

export async function adminLogin(input: FormData): Promise<ActionResult> {
  const schema = z.object({ email: f.requiredEmail, password: z.string().min(1, "Escribe tu contraseña.").max(200) });
  return runAction(schema, input, async ({ email, password }) => {
    const key = `plataforma|${email}`;
    if (await tooManyAttempts(key)) {
      throw new UserError("Demasiados intentos fallidos. Espera 15 minutos y vuelve a intentarlo.");
    }
    const [admin] = await platformDb.select().from(admins).where(eq(admins.email, email));
    const valid = await verifyPassword(password, admin?.passwordHash ?? DUMMY_HASH);
    if (!admin || !valid) {
      await recordFailedAttempt(key);
      throw new UserError("El correo o la contraseña no son correctos.");
    }
    await clearAttempts(key);
    await createAdminSession(admin.id);
    return { redirectTo: "/admin" };
  });
}

export async function adminLogout(): Promise<ActionResult> {
  await destroyAdminSession();
  return { ok: true, redirectTo: "/admin/entrar" };
}

export const changeAdminPassword = platformAction(
  z.object({ current: z.string().min(1, "Escribe tu contraseña actual."), password: f.password }),
  async (v, admin) => {
    const [row] = await platformDb.select({ hash: admins.passwordHash }).from(admins).where(eq(admins.id, admin.id));
    if (!row || !(await verifyPassword(v.current, row.hash))) {
      throw new UserError("La contraseña actual no es correcta.", { current: "No coincide." });
    }
    await platformDb.update(admins).set({ passwordHash: await hashPassword(v.password) }).where(eq(admins.id, admin.id));
    await revokeAdminSessions(admin.id);
    return { message: "Contraseña cambiada. Se cerraron tus otras sesiones." };
  },
);

/* ------------------------------ Empresas ------------------------------ */

export const createTenant = platformAction(
  z.object({
    name: f.required("Escribe el nombre de la empresa.", 120),
    slug,
    country: z.enum(COUNTRIES.map((c) => c.code), "Elige un país."),
    adminName: f.required("Escribe el nombre de la persona.", 120),
    email: f.requiredEmail,
    password: f.password,
    demo: f.checkbox,
  }),
  async (v) => {
    const tenant = await provision.createTenant({
      name: v.name,
      slug: v.slug,
      country: COUNTRIES.find((c) => c.code === v.country)!,
      admin: { name: v.adminName, email: v.email, password: v.password },
      demo: v.demo,
    });
    refresh();
    return { message: `${tenant.name} ya puede usar el CRM.` };
  },
);

export const updateTenant = platformAction(
  z.object({ id: f.id, name: f.required("Escribe el nombre de la empresa.", 120), slug }),
  async ({ id, ...v }) => {
    await provision.updateTenant(id, v);
    refresh();
    return { message: "Empresa guardada." };
  },
);

export const setTenantStatus = platformAction(
  z.object({ id: f.id, status: z.enum(["activa", "suspendida"]) }),
  async ({ id, status }) => {
    await provision.setTenantStatus(id, status);
    refresh();
    return { message: status === "activa" ? "Empresa reactivada." : "Empresa suspendida. Nadie de su equipo puede entrar." };
  },
);

export const enterTenant = platformAction(z.object({ id: f.id }), async ({ id }, admin) => {
  const tenant = await tenantById(id);
  if (!tenant) throw new UserError("La empresa ya no existe.");
  if (tenant.status !== "activa") throw new UserError("Reactiva la empresa para poder entrar.");
  await provision.enterAsSupport(tenant, admin);
  return { redirectTo: `/${tenant.slug}` };
});
