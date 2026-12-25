"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cx } from "../ui";

const SECTIONS = [
  { href: "/ajustes", label: "Empresa", admin: true },
  { href: "/ajustes/whatsapp", label: "WhatsApp", admin: true },
  { href: "/ajustes/plantillas", label: "Plantillas" },
  { href: "/ajustes/automatizaciones", label: "Automatizaciones", admin: true },
  { href: "/ajustes/respuestas", label: "Respuestas rápidas" },
  { href: "/ajustes/embudo", label: "Embudo de ventas", admin: true },
  { href: "/ajustes/etiquetas", label: "Etiquetas" },
  { href: "/ajustes/equipo", label: "Equipo", admin: true },
  { href: "/ajustes/perfil", label: "Mi perfil" },
];

export function SettingsNav({ admin }: { admin: boolean }) {
  const path = usePathname();
  const ref = useRef<HTMLElement>(null);
  // En el celular la lista es horizontal: deja a la vista la sección actual.
  useEffect(() => {
    const nav = ref.current;
    const current = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && current) nav.scrollLeft = current.offsetLeft - nav.clientWidth / 2 + current.offsetWidth / 2;
  }, [path]);
  return (
    <nav
      ref={ref}
      aria-label="Ajustes"
      className="scroll-thin relative -mx-4 flex gap-1 overflow-x-auto px-4 pb-2 md:mx-0 md:w-48 md:shrink-0 md:flex-col md:gap-0.5 md:px-0"
    >
      {SECTIONS.filter((s) => admin || !s.admin).map((s) => (
        <Link
          key={s.href}
          href={s.href}
          aria-current={path === s.href ? "page" : undefined}
          className={cx(
            "rounded-md px-3 py-2 font-medium whitespace-nowrap",
            path === s.href ? "bg-brand-soft text-brand-strong" : "text-soft hover:bg-brand-soft/60 hover:text-ink",
          )}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}
