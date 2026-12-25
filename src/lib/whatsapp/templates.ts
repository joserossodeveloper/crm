import type { TemplateComponent } from "@/db/schema";

type TemplateLike = { components: TemplateComponent[]; parameterFormat: string };

export type TemplateField = {
  /** Clave única del campo en el formulario. */
  key: string;
  section: "header" | "body" | "button";
  /** Nombre o número de la variable, tal como aparece entre llaves. */
  variable: string;
  buttonIndex?: number;
  example?: string;
};

const variablesIn = (text = "") => [...new Set([...text.matchAll(/\{\{\s*([\w]+)\s*\}\}/g)].map((m) => m[1]!))];

const find = (t: TemplateLike, type: string) => t.components.find((c) => c.type.toUpperCase() === type);

export const templateBody = (t: TemplateLike) => find(t, "BODY")?.text ?? "";
export const templateFooter = (t: TemplateLike) => find(t, "FOOTER")?.text ?? "";
export const templateButtons = (t: TemplateLike) => find(t, "BUTTONS")?.buttons ?? [];
export function templateHeader(t: TemplateLike) {
  const header = find(t, "HEADER");
  return header ? { format: (header.format ?? "TEXT").toUpperCase(), text: header.text ?? "" } : null;
}

function exampleFor(component: TemplateComponent | undefined, key: string, index: number): string | undefined {
  const ex = component?.example as Record<string, unknown> | undefined;
  const named = ex?.[`${key}_named_params`] as { example?: string }[] | undefined;
  if (named) return named[index]?.example;
  const raw = ex?.[key] as unknown[] | undefined;
  const list = Array.isArray(raw?.[0]) ? (raw[0] as unknown[]) : raw;
  const value = list?.[index];
  return typeof value === "string" ? value : undefined;
}

/** Variables que hay que completar para enviar la plantilla. */
export function templateFields(t: TemplateLike): TemplateField[] {
  const fields: TemplateField[] = [];
  const header = templateHeader(t);
  if (header?.format === "TEXT") {
    variablesIn(header.text).forEach((variable, i) =>
      fields.push({
        key: `header.${variable}`,
        section: "header",
        variable,
        example: exampleFor(find(t, "HEADER"), "header_text", i),
      }),
    );
  }
  variablesIn(templateBody(t)).forEach((variable, i) =>
    fields.push({ key: `body.${variable}`, section: "body", variable, example: exampleFor(find(t, "BODY"), "body_text", i) }),
  );
  templateButtons(t).forEach((button, buttonIndex) => {
    if (button.type.toUpperCase() !== "URL") return;
    for (const variable of variablesIn(button.url)) {
      fields.push({ key: `button.${buttonIndex}.${variable}`, section: "button", variable, buttonIndex });
    }
  });
  return fields;
}

/** Motivo por el que este CRM no puede enviar la plantilla, o null si se puede. */
export function unsupportedReason(t: TemplateLike): string | null {
  const header = templateHeader(t);
  if (header && header.format !== "TEXT") {
    return "Tiene un encabezado con imagen, video, documento o ubicación, que este CRM todavía no envía.";
  }
  const special = templateButtons(t).find((b) => !["QUICK_REPLY", "URL", "PHONE_NUMBER"].includes(b.type.toUpperCase()));
  return special ? `Usa un botón especial (${special.type}) que este CRM todavía no envía.` : null;
}

const fill = (text: string, section: string, values: Record<string, string>) =>
  text.replace(/\{\{\s*([\w]+)\s*\}\}/g, (all, v: string) => values[`${section}.${v}`] || all);

/** Texto final que verá el cliente, para la vista previa y el historial. */
export function renderTemplate(t: TemplateLike, values: Record<string, string>): string {
  const header = templateHeader(t);
  return [
    header?.format === "TEXT" ? fill(header.text, "header", values) : null,
    fill(templateBody(t), "body", values),
    templateFooter(t),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Estructura `components` que espera la API al enviar la plantilla. */
export function templateComponents(t: TemplateLike, values: Record<string, string>) {
  const named = t.parameterFormat.toUpperCase() === "NAMED";
  const fields = templateFields(t);
  const parameter = (f: TemplateField) => ({
    type: "text",
    ...(named && f.section !== "button" ? { parameter_name: f.variable } : {}),
    text: values[f.key] ?? "",
  });
  const sorted = (section: TemplateField["section"]) => {
    const list = fields.filter((f) => f.section === section);
    return named ? list : list.sort((a, b) => Number(a.variable) - Number(b.variable));
  };

  const components: Record<string, unknown>[] = [];
  const header = sorted("header");
  const body = sorted("body");
  if (header.length) components.push({ type: "header", parameters: header.map(parameter) });
  if (body.length) components.push({ type: "body", parameters: body.map(parameter) });
  for (const f of sorted("button")) {
    components.push({ type: "button", sub_type: "url", index: String(f.buttonIndex), parameters: [parameter(f)] });
  }
  return components;
}
