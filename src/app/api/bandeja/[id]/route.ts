import { type NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/server/auth";
import { getThread } from "@/server/queries/inbox";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/bandeja/[id]">) {
  if (!(await currentUser())) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const thread = await getThread((await ctx.params).id);
  return thread ? NextResponse.json(thread) : NextResponse.json({ error: "No encontrada" }, { status: 404 });
}
