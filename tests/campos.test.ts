import { expect, it } from "vitest";
import { z } from "zod";
import * as f from "@/lib/fields";

const schema = z.object({
  id: f.optionalId,
  correo: f.email,
  dia: f.day,
  hora: f.localDateTime,
  acepta: f.checkbox,
  lista: f.idList,
  nota: f.text(5),
});

it("los campos ausentes o vacíos quedan como null, no como texto vacío", () => {
  const empty = { id: null, correo: null, dia: null, hora: null, acepta: false, lista: [], nota: null };
  expect(schema.parse({})).toEqual(empty);
  expect(schema.parse({ id: "", correo: "", dia: "", hora: "", nota: "  " })).toEqual(empty);
});

it("normaliza y valida lo que sí se escribió", () => {
  expect(schema.parse({ correo: "Ana@Ejemplo.com", acepta: "on", nota: " ok " })).toMatchObject({
    correo: "ana@ejemplo.com",
    acepta: true,
    nota: "ok",
  });
  expect(schema.safeParse({ correo: "ana@" }).success).toBe(false);
  expect(schema.safeParse({ nota: "demasiado" }).success).toBe(false);
  expect(f.website.safeParse("javascript:alert(1)").success).toBe(false);
});

it("explica el error en español", () => {
  const result = schema.safeParse({ correo: "ana@", dia: "ayer" });
  expect(result.error?.issues.map((i) => i.message)).toEqual(["Escribe un correo válido.", "Fecha no válida."]);
});
