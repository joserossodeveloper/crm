export const CONTACT_STAGE_LABELS = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  calificado: "Calificado",
  cliente: "Cliente",
  inactivo: "Inactivo",
} as const;

export const TASK_TYPE_LABELS = {
  llamada: "Llamada",
  whatsapp: "WhatsApp",
  reunion: "Reunión",
  correo: "Correo",
  otra: "Otra",
} as const;

export const PRIORITY_LABELS = { baja: "Baja", normal: "Normal", alta: "Alta" } as const;

export const ACTIVITY_LABELS = {
  nota: "Nota",
  llamada: "Llamada",
  reunion: "Reunión",
  correo: "Correo",
  sistema: "Cambio",
} as const;

export const ROLE_LABELS = { admin: "Administrador", vendedor: "Vendedor" } as const;

export const QUOTE_STATUS_LABELS = {
  borrador: "Borrador",
  enviada: "Enviada",
  aceptada: "Aceptada",
  rechazada: "Rechazada",
  vencida: "Vencida",
} as const;
export type QuoteDisplayStatus = keyof typeof QUOTE_STATUS_LABELS;

export function quoteStatus(q: { status: string; validUntil: string | null }, today: string): QuoteDisplayStatus {
  if (q.status === "enviada" && q.validUntil && q.validUntil < today) return "vencida";
  return q.status as QuoteDisplayStatus;
}

export const SOURCES = [
  "WhatsApp",
  "Instagram",
  "Facebook",
  "Anuncio",
  "Sitio web",
  "Referido",
  "Google",
  "Llamada",
  "Visita",
  "Importado",
  "Otro",
] as const;

export const LOST_REASONS = [
  "Precio",
  "Eligió a la competencia",
  "No respondió",
  "Sin presupuesto",
  "No era el momento",
  "Otro",
] as const;

export const TAG_COLORS = ["gris", "verde", "azul", "ambar", "rojo", "violeta", "rosa"] as const;
export type TagColor = (typeof TAG_COLORS)[number];

export const TEMPLATE_CATEGORY_LABELS: Record<string, string> = {
  MARKETING: "Marketing",
  UTILITY: "Servicio",
  AUTHENTICATION: "Autenticación",
};

export const TEMPLATE_STATUS_LABELS: Record<string, string> = {
  APPROVED: "Aprobada",
  PENDING: "En revisión",
  IN_APPEAL: "En apelación",
  REJECTED: "Rechazada",
  PAUSED: "Pausada",
  DISABLED: "Desactivada",
  DELETED: "Eliminada",
};

/** Motivos de rechazo más comunes de Meta. */
export const TEMPLATE_REJECTIONS: Record<string, string> = {
  ABUSIVE_CONTENT: "Meta considera que el contenido incumple sus políticas.",
  PROMOTIONAL: "El contenido es promocional. Créala como Marketing.",
  TAG_CONTENT_MISMATCH: "El tipo o el idioma no corresponden al contenido.",
  INVALID_FORMAT: "Hay variables mal puestas o un formato no permitido.",
  SCAM: "Meta la marcó como posible fraude.",
};

/** Países con su moneda y zona horaria habituales, para la configuración inicial. */
export const COUNTRIES = [
  { code: "AR", name: "Argentina", currency: "ARS", timezone: "America/Argentina/Buenos_Aires" },
  { code: "BO", name: "Bolivia", currency: "BOB", timezone: "America/La_Paz" },
  { code: "CL", name: "Chile", currency: "CLP", timezone: "America/Santiago" },
  { code: "CO", name: "Colombia", currency: "COP", timezone: "America/Bogota" },
  { code: "CR", name: "Costa Rica", currency: "CRC", timezone: "America/Costa_Rica" },
  { code: "CU", name: "Cuba", currency: "CUP", timezone: "America/Havana" },
  { code: "EC", name: "Ecuador", currency: "USD", timezone: "America/Guayaquil" },
  { code: "SV", name: "El Salvador", currency: "USD", timezone: "America/El_Salvador" },
  { code: "ES", name: "España", currency: "EUR", timezone: "Europe/Madrid" },
  { code: "US", name: "Estados Unidos", currency: "USD", timezone: "America/New_York" },
  { code: "GT", name: "Guatemala", currency: "GTQ", timezone: "America/Guatemala" },
  { code: "HN", name: "Honduras", currency: "HNL", timezone: "America/Tegucigalpa" },
  { code: "MX", name: "México", currency: "MXN", timezone: "America/Mexico_City" },
  { code: "NI", name: "Nicaragua", currency: "NIO", timezone: "America/Managua" },
  { code: "PA", name: "Panamá", currency: "USD", timezone: "America/Panama" },
  { code: "PY", name: "Paraguay", currency: "PYG", timezone: "America/Asuncion" },
  { code: "PE", name: "Perú", currency: "PEN", timezone: "America/Lima" },
  { code: "PR", name: "Puerto Rico", currency: "USD", timezone: "America/Puerto_Rico" },
  { code: "DO", name: "República Dominicana", currency: "DOP", timezone: "America/Santo_Domingo" },
  { code: "UY", name: "Uruguay", currency: "UYU", timezone: "America/Montevideo" },
  { code: "VE", name: "Venezuela", currency: "VES", timezone: "America/Caracas" },
] as const;

export const CURRENCIES = [
  ...new Set(["USD", "EUR", "BRL", ...COUNTRIES.map((c) => c.currency)]),
].sort() as string[];
export const TIMEZONES = [
  ...new Set([
    ...COUNTRIES.map((c) => c.timezone as string),
    "America/Tijuana",
    "America/Monterrey",
    "America/Cancun",
    "America/Hermosillo",
    "America/Los_Angeles",
    "America/Denver",
    "America/Chicago",
    "America/Sao_Paulo",
    "Atlantic/Canary",
  ]),
].sort();

export const WEEKDAYS = [
  ["1", "Lunes"],
  ["2", "Martes"],
  ["3", "Miércoles"],
  ["4", "Jueves"],
  ["5", "Viernes"],
  ["6", "Sábado"],
  ["0", "Domingo"],
] as const;
