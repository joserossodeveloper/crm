import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { EntryCard } from "@/components/entry";
import { inTenantPath, PATH_HEADER } from "@/lib/slug";
import { tenantBySlug } from "@/server/tenants";

export const dynamic = "force-dynamic";

/**
 * Comprueba que la empresa exista y esté activa. Cada página y acción vuelve a comprobar por su cuenta
 * la sesión y el estado: esto solo decide qué se muestra.
 */
export default async function TenantLayout({ children, params }: { children: ReactNode; params: Promise<{ empresa: string }> }) {
  const { empresa } = await params;
  const tenant = await tenantBySlug(empresa);
  if (!tenant) notFound();
  if (tenant.slug !== empresa) {
    // Dirección antigua o con mayúsculas: se conserva el resto de la ruta.
    const rest = (await headers()).get(PATH_HEADER)?.replace(/^\/[^/?]*/, "") ?? "";
    redirect(inTenantPath(tenant.slug, rest || "/"));
  }
  if (tenant.status === "suspendida") {
    return <EntryCard title={tenant.name} description="Esta cuenta está suspendida por ahora. Los datos están guardados; habla con quien administra el servicio." />;
  }
  return children;
}
