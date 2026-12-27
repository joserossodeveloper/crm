import Link from "@/components/link";
import type { ComponentProps, ReactNode } from "react";
import { initials } from "@/lib/format";
import type { TagColor } from "@/lib/labels";

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

const VARIANTS = {
  primary: "bg-brand text-white hover:bg-brand-strong",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-sunken",
  ghost: "text-soft hover:bg-brand-soft hover:text-ink",
  danger: "border border-danger/40 bg-surface text-danger hover:bg-danger-soft",
} as const;
type Look = { variant?: keyof typeof VARIANTS; size?: "sm" | "md" };

export const buttonClass = ({ variant = "secondary", size = "md" }: Look, className?: string) =>
  cx(
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-55",
    size === "sm" ? "min-h-8 px-2.5 text-[13px]" : "min-h-[38px] px-3.5",
    VARIANTS[variant],
    className,
  );

export function Button({ variant, size, className, type = "button", ...props }: ComponentProps<"button"> & Look) {
  return <button type={type} className={buttonClass({ variant, size }, className)} {...props} />;
}

export function LinkButton({ variant, size, className, ...props }: ComponentProps<typeof Link> & Look) {
  return <Link className={buttonClass({ variant, size }, className)} {...props} />;
}

export function IconButton({ label, className, ...props }: ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-brand-soft hover:text-ink disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function PageHeader({
  title,
  description,
  children,
  back,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-[13px] font-medium text-muted hover:text-ink hover:underline">
            ‹ {back.label}
          </Link>
        )}
        <h1 className="text-2xl leading-tight font-bold tracking-tight break-words">{title}</h1>
        {description && <div className="mt-1 max-w-[65ch] text-muted">{description}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Card({
  title,
  action,
  children,
  className,
  flush,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Sin margen interno, para tablas y listas. */
  flush?: boolean;
}) {
  return (
    <section className={cx("card min-w-0", className)}>
      {title && (
        <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line px-4 py-2">
          <h2 className="font-semibold">{title}</h2>
          {action}
        </div>
      )}
      <div className={flush ? undefined : "p-4"}>{children}</div>
    </section>
  );
}

const TONES = {
  neutral: "bg-[#e8edea] text-soft",
  brand: "bg-brand-soft text-brand-strong",
  info: "bg-info-soft text-info",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  alert: "bg-alert-soft text-alert",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap", TONES[tone])}>
      {children}
    </span>
  );
}

const TAG_DOTS: Record<TagColor, string> = {
  gris: "#7c8c85",
  verde: "#17895f",
  azul: "#2c74bd",
  ambar: "#c98a10",
  rojo: "#cf3f35",
  violeta: "#7a56c2",
  rosa: "#cc4f8b",
};
export const tagColor = (color: string) => TAG_DOTS[color as TagColor] ?? TAG_DOTS.gris;

export function TagChip({ name, color }: { name: string; color: string }) {
  return (
    <span className="inline-flex max-w-40 items-center gap-1.5 rounded border border-line bg-surface px-1.5 py-0.5 text-xs font-medium text-soft">
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: tagColor(color) }} />
      <span className="truncate">{name}</span>
    </span>
  );
}

const AVATAR_TONES = ["#cfe8dc", "#d5e4f4", "#f4dfd0", "#e4daf3", "#f3e6bf", "#f3d7e2"];
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const hash = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-ink"
      style={{ width: size, height: size, fontSize: size * 0.37, background: AVATAR_TONES[hash % AVATAR_TONES.length] }}
    >
      {initials(name)}
    </span>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 max-w-[46ch] text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", children, action }: { tone?: "info" | "warn" | "danger" | "brand"; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={cx("flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md px-3.5 py-2.5", TONES[tone])}>
      <div className="min-w-0 flex-1 basis-60">{children}</div>
      {action}
    </div>
  );
}

/** Lista de datos "nombre: valor" para las fichas. Omite los vacíos. */
export function DataList({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="space-y-2.5">
      {items
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="grid grid-cols-[7.5rem_1fr] gap-3">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function Pagination({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Páginas" className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5">
      <span className="num text-muted">
        Página {page} de {pages}
      </span>
      <div className="flex gap-2">
        {page > 1 && (
          <LinkButton size="sm" href={href(page - 1)}>
            Anterior
          </LinkButton>
        )}
        {page < pages && (
          <LinkButton size="sm" href={href(page + 1)}>
            Siguiente
          </LinkButton>
        )}
      </div>
    </nav>
  );
}
