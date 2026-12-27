"use client";
import {
  BarChart3,
  Building2,
  CheckSquare,
  FileText,
  House,
  KanbanSquare,
  LogOut,
  type LucideIcon,
  Menu,
  MessageCircle,
  Package,
  Settings,
  UserRound,
  Users,
  X,
} from "lucide-react";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { ROLE_LABELS } from "@/lib/labels";
import { logout } from "@/server/actions/auth";
import { useApp } from "./context";
import { useAction } from "./form";
import Link, { useAppPath, useTenantPath } from "./link";
import { GlobalSearch } from "./search";
import { Avatar, cx, IconButton } from "./ui";

type Item = { href: string; label: string; icon: LucideIcon; badge?: "bandeja" | "tareas" };
const MAIN: Item[] = [
  { href: "/", label: "Inicio", icon: House },
  { href: "/bandeja", label: "Bandeja", icon: MessageCircle, badge: "bandeja" },
  { href: "/negocios", label: "Negocios", icon: KanbanSquare },
  { href: "/contactos", label: "Contactos", icon: Users },
  { href: "/tareas", label: "Tareas", icon: CheckSquare, badge: "tareas" },
];
const MORE: Item[] = [
  { href: "/empresas", label: "Empresas", icon: Building2 },
  { href: "/cotizaciones", label: "Cotizaciones", icon: FileText },
  { href: "/productos", label: "Productos", icon: Package },
  { href: "/reportes", label: "Reportes", icon: BarChart3 },
  { href: "/ajustes", label: "Ajustes", icon: Settings },
];
type Badges = { bandeja: number; tareas: number };

export function Shell({ companyName, children }: { companyName: string; children: ReactNode }) {
  const path = useAppPath();
  const { data: badges } = useSWR<Badges>(useTenantPath()("/api/avisos"), fetcher, { refreshInterval: 15_000 });
  const [menu, setMenu] = useState(false);
  const isInbox = path.startsWith("/bandeja");
  const active = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  useUnreadTitle(badges?.bandeja ?? 0);

  const link = (item: Item) => (
    <Link
      key={item.href}
      href={item.href}
      onClick={() => setMenu(false)}
      aria-current={active(item.href) ? "page" : undefined}
      className={cx(
        "flex min-h-10 items-center gap-3 rounded-md px-3 font-medium transition-colors",
        active(item.href) ? "bg-rail-hover text-white" : "text-rail-ink hover:bg-rail-hover hover:text-white",
      )}
    >
      <item.icon size={18} aria-hidden />
      <span className="flex-1">{item.label}</span>
      {item.badge && !!badges?.[item.badge] && <Count n={badges[item.badge]} of={item.badge} />}
    </Link>
  );

  return (
    <div className="flex min-h-dvh">
      <aside className="no-print sticky top-0 hidden h-dvh w-56 shrink-0 flex-col bg-rail p-3 md:flex">
        <p className="truncate px-3 pt-2 pb-4 text-[15px] font-bold text-white" title={companyName}>
          {companyName}
        </p>
        <nav aria-label="Principal" className="scroll-thin flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {MAIN.map(link)}
          <div className="my-2 border-t border-white/12" />
          {MORE.map(link)}
        </nav>
        <UserMenu />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex min-h-14 items-center gap-3 border-b border-line bg-surface px-3 md:px-6">
          <GlobalSearch />
        </header>
        <main className={cx("min-w-0 flex-1", isInbox ? "" : "mx-auto w-full max-w-7xl p-4 pb-24 md:p-6 md:pb-10")}>
          {children}
        </main>
      </div>

      <nav
        aria-label="Principal"
        className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {[MAIN[0]!, MAIN[1]!, MAIN[2]!, MAIN[3]!].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active(item.href) ? "page" : undefined}
            className={cx(
              "relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
              active(item.href) ? "text-brand" : "text-muted",
            )}
          >
            <item.icon size={21} aria-hidden />
            {item.label}
            {item.badge && !!badges?.[item.badge] && (
              <span className="absolute top-1.5 left-[calc(50%+6px)]">
                <Count n={badges[item.badge]} of={item.badge} />
              </span>
            )}
          </Link>
        ))}
        <button
          type="button"
          aria-expanded={menu}
          onClick={() => setMenu(true)}
          className="relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted"
        >
          <Menu size={21} aria-hidden />
          Más
          {!!badges?.tareas && (
            <span className="absolute top-1.5 left-[calc(50%+6px)]">
              <Count n={badges.tareas} of="tareas" />
            </span>
          )}
        </button>
      </nav>

      {menu && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" aria-label="Cerrar menú" className="absolute inset-0 bg-rail/50" onClick={() => setMenu(false)} />
          <div className="absolute inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col bg-rail p-3">
            <div className="flex items-center justify-between pb-2 pl-3">
              <span className="truncate font-bold text-white">{companyName}</span>
              <IconButton label="Cerrar menú" onClick={() => setMenu(false)} className="text-rail-ink hover:bg-rail-hover hover:text-white">
                <X size={18} />
              </IconButton>
            </div>
            <nav aria-label="Más opciones" className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
              {link(MAIN[4]!)}
              {MORE.map(link)}
            </nav>
            <UserMenu />
          </div>
        </div>
      )}
    </div>
  );
}

function Count({ n, of }: { n: number; of: "bandeja" | "tareas" }) {
  return (
    <span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-alert px-1.5 text-[11px] font-bold text-white">
      {n > 99 ? "99+" : n}
      <span className="sr-only">
        {of === "bandeja" ? (n === 1 ? " conversación sin leer" : " conversaciones sin leer") : n === 1 ? " tarea vencida" : " tareas vencidas"}
      </span>
    </span>
  );
}

function UserMenu() {
  const { user } = useApp();
  const { run, pending } = useAction();
  const to = useTenantPath();
  if (user.isSupport) {
    return (
      <div className="mt-2 border-t border-white/12 pt-3 pl-3 text-xs text-rail-ink">
        Estás dando soporte a esta empresa.
        <NextLink href="/admin" className="mt-1 block py-1 text-sm font-medium text-white underline underline-offset-2">
          Volver al panel
        </NextLink>
      </div>
    );
  }
  return (
    <div className="mt-2 flex items-center gap-2 border-t border-white/12 pt-3 pl-1">
      <Link href="/ajustes/perfil" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-1 text-white">
        <Avatar name={user.name} size={32} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{user.name}</span>
          <span className="flex items-center gap-1 text-xs text-rail-ink">
            <UserRound size={11} aria-hidden /> {ROLE_LABELS[user.role]}
          </span>
        </span>
      </Link>
      <IconButton
        label="Cerrar sesión"
        disabled={pending}
        onClick={() => run(logout, () => window.location.assign(to("/entrar")))}
        className="text-rail-ink hover:bg-rail-hover hover:text-white"
      >
        <LogOut size={17} />
      </IconButton>
    </div>
  );
}

/** Muestra "(3)" en la pestaña del navegador cuando hay mensajes sin leer. */
function useUnreadTitle(unread: number) {
  const path = usePathname();
  useEffect(() => {
    const apply = () => {
      const clean = document.title.replace(/^\(\d+\+?\) /, "");
      const next = unread ? `(${unread > 99 ? "99+" : unread}) ${clean}` : clean;
      if (document.title !== next) document.title = next;
    };
    apply();
    // Next cambia el título después de navegar; se vuelve a aplicar entonces.
    const observer = new MutationObserver(apply);
    const title = document.querySelector("title");
    if (title) observer.observe(title, { childList: true });
    return () => observer.disconnect();
  }, [unread, path]);
}
