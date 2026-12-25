import { type CountryCode, parsePhoneNumberFromString } from "libphonenumber-js";

/** Convierte lo que escriba el usuario a formato internacional (+521234567890) o null si no es válido. */
export function normalizePhone(input: string | null | undefined, country: string): string | null {
  const raw = input?.trim();
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "").replace(/^00/, "");
  if (/^521\d{10}$/.test(digits)) return canonical(`+${digits}`);
  const parsed = parsePhoneNumberFromString(raw.replace(/^00/, "+"), country as CountryCode);
  if (!parsed?.isPossible()) return null;
  return canonical(parsed.number);
}

/** México usó "+52 1" para celulares; WhatsApp todavía lo entrega así aunque ya no se marque. */
function canonical(e164: string) {
  return /^\+521\d{10}$/.test(e164) ? `+52${e164.slice(4)}` : e164;
}

/** Número en formato internacional a partir del wa_id que envía WhatsApp (solo dígitos). */
export function phoneFromWaId(waId: string | null | undefined): string | null {
  const digits = waId?.replace(/\D/g, "");
  return digits && digits.length >= 7 && digits.length <= 15 ? canonical(`+${digits}`) : null;
}

/**
 * Clave para reconocer el mismo teléfono aunque WhatsApp y la agenda lo escriban distinto:
 * México (521… / 52…), Argentina (549… / 54…) y Brasil (con o sin el noveno dígito).
 */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/\D/g, "");
  if (!digits) return null;
  if (/^521\d{10}$/.test(digits)) return `52${digits.slice(3)}`;
  if (/^549\d{10}$/.test(digits)) return `54${digits.slice(3)}`;
  const br = /^55(\d{2})9([6-9]\d{7})$/.exec(digits);
  if (br) return `55${br[1]}${br[2]}`;
  return digits;
}

export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  return parsePhoneNumberFromString(phone)?.formatInternational() ?? phone;
}
