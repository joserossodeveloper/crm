import { NextResponse } from "next/server";
import { UserError } from "@/server/action";
import { currentUser } from "@/server/auth";
import { sendMessage } from "@/server/whatsapp/send";
import { tenantRoute } from "@/server/tenants";

const MAX_REQUEST = 17 * 1024 * 1024;

/** Recibe un archivo del navegador y lo envía por WhatsApp. */
export const POST = tenantRoute(async (req, ctx: RouteContext<"/[empresa]/api/bandeja/[id]/archivo">) => {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Tu sesión terminó. Vuelve a entrar." }, { status: 401 });
  // La cookie es SameSite=Lax; además se rechazan formularios enviados desde otros sitios.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return NextResponse.json({ error: "Origen no permitido" }, { status: 403 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_REQUEST) {
    return NextResponse.json({ error: "El archivo supera el máximo de 16 MB." }, { status: 413 });
  }
  const { id } = await ctx.params;
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!/^[0-9a-f-]{36}$/i.test(id) || !(file instanceof File)) throw new UserError("Elige un archivo.");
    const message = await sendMessage(
      id,
      { kind: "media", file, caption: String(form.get("caption") ?? "") },
      { userId: user.id },
    );
    if (message.status === "fallido") throw new UserError(message.errorMessage ?? "No se pudo enviar el archivo.");
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof UserError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[archivo]", err);
    return NextResponse.json({ error: "No se pudo enviar el archivo." }, { status: 500 });
  }
});
