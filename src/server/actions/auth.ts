"use server";
import { and, count, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { settings, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import * as f from "@/lib/fields";
import { COUNTRIES } from "@/lib/labels";
import { action, type ActionResult, runAction, UserError } from "../action";
import {
  clearAttempts,
  createSession,
  destroySession,
  recordFailedAttempt,
  revokeSessions,
  tooManyAttempts,
} from "../auth";
import { loadDemoData } from "../demo";
import { ensureStages, loadSettings } from "../settings";

const setupSchema = z.object({
  companyName: f.required("Escribe el nombre de tu empresa.", 120),
  country: z.enum(COUNTRIES.map((c) => c.code), "Elige tu país."),
  name: f.required("Escribe tu nombre.", 120),
  email: f.requiredEmail,
  password: f.password,
  demo: f.checkbox,
});

/** Primer arranque: crea la empresa y su administrador. Solo funciona si todavía no hay usuarios. */
export async function setup(input: FormData): Promise<ActionResult> {
  return runAction(setupSchema, input, async (v) => {
    const passwordHash = await hashPassword(v.password);
    await loadSettings();
    const user = await db.transaction(async (tx) => {
      // Bloquea la fila de configuración: dos registros simultáneos no crean dos administradores.
      await tx.select().from(settings).where(eq(settings.id, 1)).for("update");
      const [existing] = await tx.select({ n: count() }).from(users);
      if (existing!.n > 0) throw new UserError("El CRM ya está configurado. Entra con tu correo y contraseña.");
      const country = COUNTRIES.find((c) => c.code === v.country)!;
      await tx
        .update(settings)
        .set({
          companyName: v.companyName,
          companyEmail: v.email,
          country: country.code,
          currency: country.currency,
          timezone: country.timezone,
        })
        .where(eq(settings.id, 1));
      const [created] = await tx
        .insert(users)
        .values({ name: v.name, email: v.email, passwordHash, role: "admin" })
        .returning({ id: users.id });
      return created!;
    });
    await ensureStages();
    if (v.demo) await loadDemoData(user.id);
    await createSession(user.id);
    return { redirectTo: "/" };
  });
}

const DUMMY_HASH = `scrypt:${Buffer.alloc(16).toString("base64")}:${Buffer.alloc(64).toString("base64")}`;

export async function login(input: FormData): Promise<ActionResult> {
  const schema = z.object({ email: f.requiredEmail, password: z.string().min(1, "Escribe tu contraseña.").max(200) });
  return runAction(schema, input, async ({ email, password }) => {
    if (await tooManyAttempts(email)) {
      throw new UserError("Demasiados intentos fallidos. Espera 15 minutos y vuelve a intentarlo.");
    }
    const [user] = await db.select().from(users).where(eq(users.email, email));
    // Se calcula siempre, para no revelar por el tiempo de respuesta si el correo existe.
    const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !valid) {
      await recordFailedAttempt(email);
      throw new UserError("El correo o la contraseña no son correctos.");
    }
    if (!user.active) throw new UserError("Tu acceso está desactivado. Habla con el administrador.");
    await clearAttempts(email);
    await createSession(user.id);
    return { redirectTo: "/" };
  });
}

export async function logout(): Promise<ActionResult> {
  await destroySession();
  return { ok: true, redirectTo: "/entrar" };
}

export const saveProfile = action(
  z.object({ name: f.required("Escribe tu nombre.", 120), email: f.requiredEmail }),
  async (v, user) => {
    const [taken] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, v.email), ne(users.id, user.id)));
    if (taken) throw new UserError("Ese correo ya lo usa otra persona del equipo.", { email: "Ese correo ya está en uso." });
    await db.update(users).set(v).where(eq(users.id, user.id));
    revalidatePath("/", "layout");
    return { message: "Perfil guardado." };
  },
);

export const changePassword = action(
  z.object({ current: z.string().min(1, "Escribe tu contraseña actual."), password: f.password }),
  async (v, user) => {
    const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id));
    if (!row || !(await verifyPassword(v.current, row.hash))) {
      throw new UserError("La contraseña actual no es correcta.", { current: "No coincide." });
    }
    await db.update(users).set({ passwordHash: await hashPassword(v.password) }).where(eq(users.id, user.id));
    await revokeSessions(user.id, true);
    return { message: "Contraseña cambiada. Se cerraron tus otras sesiones." };
  },
);
