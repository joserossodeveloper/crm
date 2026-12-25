import { z } from "zod";

// Cualquier error sin mensaje propio también sale en español.
z.config(z.locales.es());

/** Validadores para formularios: los campos vacíos llegan como "" y se guardan como null. */
export const text = (max = 200) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .nullish()
    .transform((v) => v || null);
export const required = (message: string, max = 200) =>
  z.string({ error: message }).trim().min(1, message).max(max, `Máximo ${max} caracteres.`);
export const optionalId = z
  .union([z.uuid(), z.literal(""), z.null()], "Registro no válido.")
  .optional()
  .transform((v) => v || null);
export const id = z.uuid("Registro no válido.");
export const email = z
  .union([z.literal(""), z.null(), z.email("Escribe un correo válido.")], "Escribe un correo válido.")
  .optional()
  .transform((v) => v?.trim().toLowerCase() || null);
export const requiredEmail = z
  .string({ error: "Escribe un correo válido." })
  .trim()
  .toLowerCase()
  .pipe(z.email("Escribe un correo válido."));
export const day = z
  .union([z.literal(""), z.null(), z.iso.date("Fecha no válida.")], "Fecha no válida.")
  .optional()
  .transform((v) => v || null);
export const localDateTime = z
  .union([z.literal(""), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Fecha no válida.")], "Fecha no válida.")
  .optional()
  .transform((v) => v || null);
export const amount = (max = 999_999_999_999) =>
  z.coerce
    .number({ error: "Escribe un número." })
    .min(0, "No puede ser negativo.")
    .max(max, "El valor es demasiado grande.");
export const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal("false"), z.boolean(), z.null()])
  .optional()
  .transform((v) => v === "on" || v === "true" || v === true);
export const password = z
  .string()
  .min(8, "La contraseña debe tener al menos 8 caracteres.")
  .max(200, "Máximo 200 caracteres.");
export const idList = z
  .union([z.array(z.string()), z.string()])
  .optional()
  .transform((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean))
  .pipe(z.array(z.uuid()));
export const website = text(300).refine((v) => !v || !/^\s*javascript:/i.test(v), "Dirección no válida.");
