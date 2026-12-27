import { type NextRequest, NextResponse } from "next/server";
import { isSlug, PATH_HEADER, TENANT_HEADER } from "@/lib/slug";

/**
 * Anota qué empresa va en la dirección, para que páginas y acciones sepan con qué datos trabajar.
 * No concede acceso: la sesión se busca después dentro de esa misma empresa.
 */
export function proxy(req: NextRequest) {
  const headers = new Headers(req.headers);
  const slug = req.nextUrl.pathname.split("/")[1]?.toLowerCase();
  // Siempre se borra o reemplaza lo que haya enviado el navegador.
  if (isSlug(slug)) headers.set(TENANT_HEADER, slug);
  else headers.delete(TENANT_HEADER);
  headers.set(PATH_HEADER, req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

// Las rutas /api leen la empresa de su propia dirección; además reciben archivos grandes.
export const config = { matcher: ["/((?!_next/|api/|[^/]+/api/).*)"] };
