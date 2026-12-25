import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { settings, type Settings } from "@/db/schema";
import { decrypt, randomToken } from "@/lib/crypto";
import { WhatsAppClient, type WhatsAppConfig } from "@/lib/whatsapp/client";
import { loadSettings } from "../settings";

export type FullConfig = Partial<Omit<WhatsAppConfig, "apiVersion">> & {
  apiVersion: string;
  appSecret: string | null;
  verifyToken: string | null;
  /** Qué valores vienen de variables de entorno (no se pueden editar en pantalla). */
  fromEnv: boolean;
};

export function readConfig(s: Settings): FullConfig {
  const env = process.env;
  return {
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || s.waPhoneNumberId || undefined,
    wabaId: env.WHATSAPP_WABA_ID || s.waWabaId || null,
    accessToken: env.WHATSAPP_ACCESS_TOKEN || decrypt(s.waAccessTokenEnc) || undefined,
    appSecret: env.WHATSAPP_APP_SECRET || decrypt(s.waAppSecretEnc),
    verifyToken: env.WHATSAPP_VERIFY_TOKEN || s.waVerifyToken,
    apiVersion: env.WHATSAPP_API_VERSION || s.waApiVersion,
    fromEnv: !!(env.WHATSAPP_ACCESS_TOKEN || env.WHATSAPP_PHONE_NUMBER_ID),
  };
}

/** WhatsApp está listo para enviar. Mientras sea falso, el CRM trabaja en modo de simulación. */
export const isConnected = (c: FullConfig) => !!(c.phoneNumberId && c.accessToken);

export function clientFrom(c: FullConfig): WhatsAppClient | null {
  if (!c.phoneNumberId || !c.accessToken) return null;
  return new WhatsAppClient({
    phoneNumberId: c.phoneNumberId,
    accessToken: c.accessToken,
    wabaId: c.wabaId ?? null,
    apiVersion: c.apiVersion,
  });
}

export const getClient = async () => clientFrom(readConfig(await loadSettings()));

/** El token de verificación se genera una sola vez y se copia en el panel de Meta. */
export async function ensureVerifyToken(): Promise<string> {
  const existing = readConfig(await loadSettings()).verifyToken;
  if (existing) return existing;
  await db
    .update(settings)
    .set({ waVerifyToken: randomToken(18) })
    .where(and(eq(settings.id, 1), isNull(settings.waVerifyToken)));
  return (await loadSettings()).waVerifyToken!;
}
