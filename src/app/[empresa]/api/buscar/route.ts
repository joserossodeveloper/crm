import { NextResponse } from "next/server";
import { currentUser } from "@/server/auth";
import { searchAll } from "@/server/queries/crm";
import { tenantRoute } from "@/server/tenants";

export const GET = tenantRoute(async (req) => {
  if (!(await currentUser())) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  const type = req.nextUrl.searchParams.get("tipo");
  const only = type === "contactos" || type === "empresas" || type === "negocios" ? type : undefined;
  if (!q && !only) return NextResponse.json({ contactos: [], empresas: [], negocios: [] });
  return NextResponse.json(await searchAll(q, only));
});
