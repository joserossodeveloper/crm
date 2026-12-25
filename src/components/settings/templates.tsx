"use client";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { createTemplate, syncTemplates } from "@/server/actions/settings";
import { ActionForm, FormActions, Input, Select, Textarea, useAction } from "../form";
import { Button } from "../ui";

export function SyncButton() {
  const { run, pending } = useAction();
  return (
    <Button disabled={pending} onClick={() => run(() => syncTemplates({}))}>
      <RefreshCw size={16} aria-hidden className={pending ? "animate-spin" : undefined} /> Traer de Meta
    </Button>
  );
}

const LANGUAGES = [
  ["es", "Español"],
  ["es_MX", "Español (México)"],
  ["es_AR", "Español (Argentina)"],
  ["es_ES", "Español (España)"],
  ["en_US", "Inglés (Estados Unidos)"],
  ["pt_BR", "Portugués (Brasil)"],
] as const;

export function TemplateForm() {
  const [body, setBody] = useState("");
  const variables = [...new Set([...body.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!))];
  const submit = (data: FormData) => {
    const text = (name: string) => String(data.get(name) ?? "");
    return createTemplate({
      name: text("name"),
      language: text("language"),
      category: text("category") as "UTILITY" | "MARKETING",
      header: text("header"),
      body: text("body"),
      footer: text("footer"),
      buttons: data.getAll("button").map(String),
      examples: data.getAll("example").map(String),
    });
  };
  return (
    <ActionForm action={submit}>
      <Input label="Nombre" name="name" required autoComplete="off" hint="Minúsculas, números y guion bajo, por ejemplo: recordatorio_cita" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Tipo" name="category" defaultValue="UTILITY" hint="Meta puede cambiarlo si no corresponde al contenido.">
          <option value="UTILITY">Servicio: avisos, citas, pedidos</option>
          <option value="MARKETING">Marketing: promociones, novedades</option>
        </Select>
        <Select label="Idioma" name="language" defaultValue="es">
          {LANGUAGES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <Input label="Título (opcional)" name="header" maxLength={60} />
      <Textarea
        label="Mensaje"
        name="body"
        required
        rows={5}
        maxLength={1024}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Hola {{1}}, tu pedido {{2}} ya está listo para entrega."
        hint="Escribe {{1}}, {{2}}… donde vayan los datos que cambian en cada envío."
      />
      {variables.length > 0 && (
        <fieldset className="rounded-md bg-sunken p-3">
          <legend className="sr-only">Ejemplos</legend>
          <p className="mb-2 text-muted">Meta pide un ejemplo de cada dato para revisar la plantilla.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {variables.map((v) => (
              <Input key={v} label={`Ejemplo de {{${v}}}`} name="example" />
            ))}
          </div>
        </fieldset>
      )}
      <Input label="Pie (opcional)" name="footer" maxLength={60} placeholder="Responde BAJA para no recibir más mensajes" />
      <fieldset>
        <legend className="mb-1 font-medium">Botones de respuesta (opcional)</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <input key={n} name="button" maxLength={25} aria-label={`Botón ${n}`} placeholder={`Botón ${n}`} className="control" />
          ))}
        </div>
      </fieldset>
      <FormActions>Crear plantilla</FormActions>
    </ActionForm>
  );
}
