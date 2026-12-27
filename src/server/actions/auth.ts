"use server";
import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, runInTenant } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import * as f from "@/lib/fields";
import { action, type ActionResult, runAction, UserError } from "../action";
import { clearAttempts, recordFailedAttempt, tooManyAttempts } from "../attempts";
import { createSession, destroySession, revokeSessions } from "../auth";
import { type Account, accountsFor, activeTenants, requestTenant, scoped } from "../tenants";

const DUMMY_HASH = `scrypt:${Buffer.alloc(16).toString("base64")}:${Buffer.alloc(64).toString("base64")}`;

/** Empresas a las que se puede entrar con un correo y una contraseña, cuando son varias. */
export type LoginChoices = { choices: { slug: string; name: string }[] };

/**
 * Entrada al CRM. Desde /<empresa>/entrar solo busca en esa empresa; desde /entrar, en todas.
 * Cada empresa guarda sus propias contraseñas, así que ninguna puede dar acceso a otra.
 */
export async function login(input: FormData): Promise<ActionResult<LoginChoices>> {
  const schema = z.object({ email: f.requiredEmail, password: z.string().min(1, "Escribe tu contraseña.").max(200) });
  return runAction(schema, input, async ({ email, password }) => {
    if (await tooManyAttempts(email)) {
      throw new UserError("Demasiados intentos fallidos. Espera 15 minutos y vuelve a intentarlo.");
    }
    const here = await requestTenant();
    if (here && here.status !== "activa") throw new UserError("La cuenta de esta empresa está suspendida.");
    const accounts = await accountsFor(email, here ? [here] : await activeTenants());
    // Se calcula siempre al menos una vez, para no revelar por el tiempo de respuesta si el correo existe.
    if (!accounts.length) await verifyPassword(password, DUMMY_HASH);
    const valid: Account[] = [];
    for (const account of accounts) if (await verifyPassword(password, account.passwordHash)) valid.push(account);
    if (!valid.length) {
      await recordFailedAttempt(email);
      throw new UserError("El correo o la contraseña no son correctos.");
    }
    const open = valid.filter((account) => account.active);
    if (!open.length) throw new UserError("Tu acceso está desactivado. Habla con el administrador.");
    await clearAttempts(email);
    for (const { tenant, userId } of open) await runInTenant(tenant, () => createSession(userId));
    if (here) return { redirectTo: "/" };
    if (open.length === 1) return { redirectTo: `/${open[0]!.tenant.slug}` };
    return { data: { choices: open.map(({ tenant }) => ({ slug: tenant.slug, name: tenant.name })) } };
  });
}

export const logout = scoped(async (): Promise<ActionResult> => {
  await destroySession();
  return { ok: true };
});

export const saveProfile = action(
  z.object({ name: f.required("Escribe tu nombre.", 120), email: f.requiredEmail }),
  async (v, user) => {
    if (user.isSupport) throw new UserError("El acceso de soporte no tiene perfil en la empresa.");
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
