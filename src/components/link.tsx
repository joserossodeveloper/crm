"use client";
import NextLink from "next/link";
import { useParams, usePathname } from "next/navigation";
import { type ComponentProps, useCallback } from "react";
import { inTenantPath } from "@/lib/slug";

/** Convierte "/contactos" en "/<empresa>/contactos" según la empresa que se está viendo. */
export function useTenantPath() {
  const { empresa } = useParams<{ empresa?: string }>();
  return useCallback((path: string) => (empresa && path.startsWith("/") ? inTenantPath(empresa, path) : path), [empresa]);
}

/** Dirección actual sin el tramo de la empresa: "/<empresa>/contactos" → "/contactos" */
export function useAppPath() {
  const path = usePathname();
  const { empresa } = useParams<{ empresa?: string }>();
  return empresa ? path.slice(empresa.length + 1) || "/" : path;
}

/** Enlace dentro del CRM. Las pantallas escriben "/contactos" sin preocuparse de la empresa. */
export default function Link({ href, ...props }: Omit<ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  return <NextLink href={useTenantPath()(href)} {...props} />;
}

/** Descarga desde una ruta /api de la empresa. */
export function DownloadLink({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  return <a href={useTenantPath()(href)} download {...props} />;
}
