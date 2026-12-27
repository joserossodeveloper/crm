import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSlug } from "@/lib/slug";
import { hasAdmins, LAST_COOKIE } from "@/server/auth";

export const dynamic = "force-dynamic";

/** La dirección sin empresa: lleva a la última que se usó en este navegador o a la entrada general. */
export default async function RootPage() {
  if (!(await hasAdmins())) redirect("/configurar");
  const last = (await cookies()).get(LAST_COOKIE)?.value;
  redirect(isSlug(last) ? `/${last}` : "/entrar");
}
