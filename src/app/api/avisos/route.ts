import { NextResponse } from "next/server";
import { currentUser } from "@/server/auth";
import { getBadges } from "@/server/queries/crm";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  return NextResponse.json(await getBadges(user.id));
}
