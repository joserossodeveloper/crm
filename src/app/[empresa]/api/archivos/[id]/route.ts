import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { mediaFiles } from "@/db/schema";
import { currentUser } from "@/server/auth";
import { fetchMedia } from "@/server/whatsapp/webhook";
import { tenantRoute } from "@/server/tenants";

const INLINE = /^(image\/(jpeg|png|webp|gif)|audio\/|video\/|application\/pdf$)/;

export const GET = tenantRoute(async (req, ctx: RouteContext<"/[empresa]/api/archivos/[id]">) => {
  if (!(await currentUser())) return new NextResponse("Sin sesión", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("No encontrado", { status: 404 });
  const load = async () => (await db.select().from(mediaFiles).where(eq(mediaFiles.id, id)))[0];
  let file = await load();
  if (file && !file.data && (await fetchMedia(id))) file = await load();
  if (!file?.data) return new NextResponse(file?.error ?? "Archivo no disponible", { status: 404 });

  const name = encodeURIComponent(file.filename ?? `archivo-${id.slice(0, 8)}`);
  // Los formatos que el navegador podría ejecutar (HTML, SVG) siempre se descargan.
  const inline = INLINE.test(file.mime) && !req.nextUrl.searchParams.has("descargar");
  const headers: Record<string, string> = {
    "Content-Type": inline ? file.mime : "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
    "Cache-Control": "private, max-age=86400",
    "Accept-Ranges": "bytes",
    // El visor de PDF del navegador no funciona dentro de "sandbox".
    ...(file.mime !== "application/pdf" && { "Content-Security-Policy": "default-src 'none'; sandbox" }),
  };
  // Safari exige respuestas por rangos para reproducir audio y video.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const total = file.data.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (start > end || start >= total) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
    }
    return new NextResponse(new Uint8Array(file.data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${total}` },
    });
  }
  return new NextResponse(new Uint8Array(file.data), { headers });
});
