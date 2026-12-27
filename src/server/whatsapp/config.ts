import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { settings, type Settings } from "@/db/schema";
import { decrypt, randomToken } from "@/lib/crypto";
import { WhatsAppClient, type WhatsAppConfig } from "@/lib/whatsapp/client";
import { loadSettings } from "../settings";
import { scoped } from "../tenants";

export type FullConfig = Partial<Omit<WhatsAppConfig, "apiVersion">> & {
  apiVersion: string;
  appSecret: string | null;
  verifyToken: string | null;
};

/** Las credenciales son siempre las de la empresa: nunca se comparten por variables de entorno. */
export function readConfig(s: Settings): FullConfig {
  return {
    phoneNumberId: s.waPhoneNumberId ?? undefined,
    wabaId: s.waWabaId,
    accessToken: decrypt(s.waAccessTokenEnc) ?? undefined,
    appSecret: decrypt(s.waAppSecretEnc),
    verifyToken: s.waVerifyToken,
    apiVersion: process.env.WHATSAPP_API_VERSION || s.waApiVersion,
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
export const ensureVerifyToken = scoped(async function ensureVerifyToken(): Promise<string> {
  const existing = readConfig(await loadSettings()).verifyToken;
  if (existing) return existing;
  await db
    .update(settings)
    .set({ waVerifyToken: randomToken(18) })
    .where(and(eq(settings.id, 1), isNull(settings.waVerifyToken)));
  return (await loadSettings()).waVerifyToken!;
});
