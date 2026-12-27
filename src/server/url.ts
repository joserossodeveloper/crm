import "server-only";
import { headers } from "next/headers";
import { activeTenant } from "@/db";
import { inTenantPath } from "@/lib/slug";
import { requestTenant } from "./tenants";

/** Dirección pública del CRM: APP_URL si está definida o, si no, la que usa el navegador. */
export async function appUrl(): Promise<string> {
  const fixed = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  if (fixed) return fixed.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Dirección pública de una pantalla de la empresa en curso. */
export async function tenantUrl(path: string): Promise<string> {
  const tenant = activeTenant() ?? (await requestTenant());
  if (!tenant) throw new Error("Dirección sin empresa.");
  return `${await appUrl()}${inTenantPath(tenant.slug, path)}`;
}
