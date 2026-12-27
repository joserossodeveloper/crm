import { after, type NextRequest, NextResponse } from "next/server";
import { runInTenant } from "@/db";
import type { Tenant } from "@/db/platform";
import type { WebhookPayload } from "@/lib/whatsapp/payload";
import { validSignature } from "@/lib/whatsapp/signature";
import { loadSettings } from "@/server/settings";
import { tenantById } from "@/server/tenants";
import { readConfig } from "@/server/whatsapp/config";
import { afterReceive, pruneEvents, recordAndProcess } from "@/server/whatsapp/webhook";

type Context = RouteContext<"/api/whatsapp/webhook/[id]">;

/** Cada empresa tiene su propia dirección de avisos, que se identifica por su id y no cambia nunca. */
const forTenant = (handler: (req: NextRequest, tenant: Tenant) => Promise<Response>) => async (req: NextRequest, ctx: Context) => {
  const tenant = await tenantById((await ctx.params).id);
  if (!tenant) return new NextResponse("No existe", { status: 404 });
  return runInTenant(tenant, () => handler(req, tenant));
};

/** Meta llama aquí una vez para comprobar que la dirección es nuestra. */
export const GET = forTenant(async (req) => {
  const params = req.nextUrl.searchParams;
  const { verifyToken } = readConfig(await loadSettings());
  const matches =
    params.get("hub.mode") === "subscribe" && !!verifyToken && params.get("hub.verify_token") === verifyToken;
  if (!matches) return new NextResponse("Token de verificación incorrecto", { status: 403 });
  return new NextResponse(params.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" } });
});

/** Mensajes, estados de entrega y cambios de plantillas. */
export const POST = forTenant(async (req, tenant) => {
  const raw = Buffer.from(await req.arrayBuffer());
  const { appSecret } = readConfig(await loadSettings());
  if (!appSecret) return new NextResponse("Falta configurar la clave secreta de la app", { status: 503 });
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"), appSecret)) {
    return new NextResponse("Firma no válida", { status: 401 });
  }
  let payload: WebhookPayload;
  try {
    payload = JSON.parse(raw.toString("utf8")) as WebhookPayload;
  } catch {
    return new NextResponse("JSON no válido", { status: 400 });
  }
  const outcome = await recordAndProcess(payload);
  // Se responde a Meta de inmediato; las descargas y respuestas automáticas siguen después.
  after(() =>
    runInTenant(tenant, async () => {
      // Una empresa suspendida no pierde sus mensajes, pero el CRM deja de responder por ella.
      await afterReceive(outcome.received, { reply: tenant.status === "activa" });
      if (Math.random() < 0.02) await pruneEvents();
    }),
  );
  return NextResponse.json({ ok: true });
});
