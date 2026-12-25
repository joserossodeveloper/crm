import { createHmac, timingSafeEqual } from "node:crypto";

/** Comprueba que el aviso venga de Meta: firma HMAC-SHA256 del cuerpo con la clave secreta de la app. */
export function validSignature(rawBody: Buffer | string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const received = Buffer.from(header.slice(7), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export const sign = (rawBody: string, appSecret: string) =>
  `sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;
