import { NextResponse } from "next/server";
import { currentUser } from "@/server/auth";
import { type InboxFilter, listConversations } from "@/server/queries/inbox";
import { tenantRoute } from "@/server/tenants";

const FILTERS: InboxFilter[] = ["todas", "mias", "sin_leer", "sin_asignar", "cerradas"];

export const GET = tenantRoute(async (req) => {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const params = req.nextUrl.searchParams;
  const filter = FILTERS.find((f) => f === params.get("filtro")) ?? "todas";
  return NextResponse.json(await listConversations(filter, (params.get("q") ?? "").slice(0, 100), user.id));
});
