import type { BusinessHours } from "@/db/schema";

const DAY_MS = 24 * 60 * 60 * 1000;

/** WhatsApp solo permite texto libre durante las 24 horas siguientes al último mensaje del cliente. */
export function windowClosesAt(lastInboundAt: Date | string | null | undefined): Date | null {
  return lastInboundAt ? new Date(new Date(lastInboundAt).getTime() + DAY_MS) : null;
}
export function windowOpen(lastInboundAt: Date | string | null | undefined, now = new Date()): boolean {
  const closes = windowClosesAt(lastInboundAt);
  return !!closes && closes > now;
}

export function insideBusinessHours(hours: BusinessHours | null, timeZone: string, now = new Date()): boolean {
  if (!hours) return true;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const weekday = String(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday ?? ""));
  const slot = hours[weekday];
  if (!slot) return false;
  const time = `${parts.hour}:${parts.minute}`;
  return time >= slot.from && time < slot.to;
}

const OPT_OUT = new Set(["baja", "stop", "alto", "darme de baja", "no recibir mas", "cancelar suscripcion", "unsubscribe"]);

/** El cliente pidió no recibir más mensajes. Solo cuenta si el mensaje es exactamente eso. */
export function isOptOut(body: string | null | undefined): boolean {
  const clean = body
    ?.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\s]/gu, "")
    .trim()
    .toLowerCase();
  return !!clean && OPT_OUT.has(clean);
}

const MB = 1024 * 1024;
/** Formatos y tamaños que acepta WhatsApp. Los documentos se limitan a 16 MB para no inflar la base de datos. */
const MEDIA_RULES = [
  { type: "image", mimes: ["image/jpeg", "image/png"], max: 5 * MB, label: "5 MB" },
  { type: "video", mimes: ["video/mp4", "video/3gpp"], max: 16 * MB, label: "16 MB" },
  { type: "audio", mimes: ["audio/aac", "audio/mp4", "audio/mpeg", "audio/amr", "audio/ogg"], max: 16 * MB, label: "16 MB" },
  {
    type: "document",
    mimes: [
      "application/pdf",
      "text/plain",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-powerpoint",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ],
    max: 16 * MB,
    label: "16 MB",
  },
] as const;

export const ACCEPTED_MIMES = MEDIA_RULES.flatMap((r) => r.mimes).join(",");

export function checkMedia(mime: string, size: number): { type: string } | { error: string } {
  const base = mime.split(";")[0]!.trim().toLowerCase();
  const rule = MEDIA_RULES.find((r) => (r.mimes as readonly string[]).includes(base));
  if (!rule) return { error: "WhatsApp no acepta este tipo de archivo. Usa JPG, PNG, MP4, audio, PDF u Office." };
  if (size > rule.max) return { error: `El archivo supera el máximo de ${rule.label}.` };
  return { type: rule.type };
}

export const MESSAGE_TYPE_LABELS: Record<string, string> = {
  image: "Imagen",
  video: "Video",
  audio: "Audio",
  voice: "Nota de voz",
  document: "Documento",
  sticker: "Sticker",
  location: "Ubicación",
  contacts: "Contacto compartido",
  order: "Pedido",
  interactive: "Respuesta",
  button: "Respuesta",
  template: "Plantilla",
  unsupported: "Mensaje no compatible",
};

export function preview(type: string, body: string | null): string {
  if (body && ["text", "template", "button", "interactive"].includes(type)) return body.slice(0, 160);
  const label = MESSAGE_TYPE_LABELS[type] ?? "Mensaje";
  return (body ? `${label}: ${body}` : label).slice(0, 160);
}
