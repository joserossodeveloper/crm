import { NextResponse } from "next/server";
import { currentUser } from "@/server/auth";
import { getThread } from "@/server/queries/inbox";
import { tenantRoute } from "@/server/tenants";

export const GET = tenantRoute(async (_req, ctx: RouteContext<"/[empresa]/api/bandeja/[id]">) => {
  if (!(await currentUser())) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const thread = await getThread((await ctx.params).id);
  return thread ? NextResponse.json(thread) : NextResponse.json({ error: "No encontrada" }, { status: 404 });
});
