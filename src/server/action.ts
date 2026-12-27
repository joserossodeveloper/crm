import "server-only";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { runInTenant } from "@/db";
import { currentUser, type SessionUser } from "./auth";
import { requestTenant } from "./tenants";

export type ActionResult<T = unknown> =
  | { ok: true; message?: string; data?: T; redirectTo?: string }
  | { ok: false; error: string; fields?: Record<string, string> };

/** Error con un mensaje pensado para mostrarse al usuario. */
export class UserError extends Error {
  constructor(
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

type Options = { admin?: boolean };
type Handler<S extends z.ZodType, T> = (
  input: z.output<S>,
  user: SessionUser,
) => Promise<{ message?: string; data?: T; redirectTo?: string } | void>;

/** Convierte FormData en un objeto; los campos repetidos quedan como lista. */
function toObject(input: unknown): unknown {
  if (!(input instanceof FormData)) return input;
  const out: Record<string, unknown> = {};
  for (const key of new Set(input.keys())) {
    if (key.startsWith("$")) continue;
    const all = input.getAll(key);
    out[key] = all.length > 1 || key.endsWith("[]") ? all : all[0];
  }
  return out;
}

export async function runAction<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  handler: (value: z.output<S>) => Promise<{ message?: string; data?: T; redirectTo?: string } | void>,
): Promise<ActionResult<T>> {
  try {
    const parsed = schema.safeParse(toObject(input));
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) fields[String(issue.path[0] ?? "")] ??= issue.message;
      return { ok: false, error: Object.values(fields)[0] ?? "Revisa los datos.", fields };
    }
    return { ok: true, ...(await handler(parsed.data)) };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof UserError) return { ok: false, error: err.message, fields: err.fields };
    console.error("[acción]", err);
    return { ok: false, error: "Algo salió mal al guardar. Inténtalo de nuevo." };
  }
}

/** Acción de una empresa: solo ve sus datos y exige sesión en ella. Valida y devuelve errores legibles. */
export function action<S extends z.ZodType, T = unknown>(schema: S, handler: Handler<S, T>, options: Options = {}) {
  return async (input: z.input<S> | FormData): Promise<ActionResult<T>> => {
    const tenant = await requestTenant();
    if (!tenant) return { ok: false, error: "Esta empresa ya no existe." };
    if (tenant.status !== "activa") return { ok: false, error: "La cuenta de esta empresa está suspendida." };
    return runInTenant(tenant, async (): Promise<ActionResult<T>> => {
      const user = await currentUser();
      if (!user) return { ok: false, error: "Tu sesión terminó. Vuelve a entrar para continuar." };
      if (options.admin && user.role !== "admin") {
        return { ok: false, error: "Solo un administrador puede hacer esto." };
      }
      return runAction(schema, input, (value) => handler(value, user));
    });
  };
}
