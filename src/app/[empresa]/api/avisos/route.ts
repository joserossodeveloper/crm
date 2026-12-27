import { NextResponse } from "next/server";
import { currentUser } from "@/server/auth";
import { getBadges } from "@/server/queries/crm";
import { tenantRoute } from "@/server/tenants";

export const GET = tenantRoute(async () => {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  return NextResponse.json(await getBadges(user.id));
});
