"use client";
import Link from "@/components/link";
import { useRef, useState } from "react";
import { money, number } from "@/lib/format";
import { useApp } from "./context";
import { cx } from "./ui";

type Format = "dinero" | "cantidad";
export type Point = { key: string; label: string; tick: string; values: number[]; note?: string };
export type Series = { name: string; color: "marca" | "naranja" };
const COLORS = { marca: "#12876a", naranja: "#d9772b" } as const;

function useFormat(format: Format) {
  const { region } = useApp();
  return (n: number, compact = false) => (format === "dinero" ? money(n, region, compact) : number(n, region.country));
}

/** Tope "redondo" de la escala (1, 2, 2.5, 5 × 10ⁿ), siempre divisible en dos partes legibles. */
function scaleTop(max: number, whole: boolean) {
  if (max <= 0) return whole ? 2 : 100;
  const power = 10 ** Math.floor(Math.log10(max));
  const top = [1, 2, 4, 5, 6, 8, 10].map((m) => m * power).find((v) => v >= max)!;
  return whole ? Math.max(2, Math.ceil(top / 2) * 2) : top;
}

/** Columnas por periodo. Se puede recorrer con el mouse, el dedo o las flechas del teclado. */
export function ColumnChart({ points, series, format, title }: { points: Point[]; series: Series[]; format: Format; title: string }) {
  const show = useFormat(format);
  const [active, setActive] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const top = scaleTop(Math.max(0, ...points.flatMap((p) => p.values)), format === "cantidad");
  // Solo se rotulan los periodos que caben sin encimarse.
  const every = Math.ceil(points.length / 7);
  const current = active === null ? null : points[active];

  const pick = (clientX: number) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box) return;
    setActive(Math.min(points.length - 1, Math.max(0, Math.floor(((clientX - box.left) / box.width) * points.length))));
  };

  return (
    <figure>
      {series.length > 1 && (
        <figcaption className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-soft">
          {series.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: COLORS[s.color] }} />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}
      <div className="grid grid-cols-[auto_1fr] gap-x-2.5">
        <div aria-hidden className="num flex h-44 flex-col justify-between text-right text-xs text-muted">
          {[top, top / 2, 0].map((v) => (
            <span key={v} className="-my-2 leading-4">
              {show(v, true)}
            </span>
          ))}
        </div>
        <div
          ref={plot}
          role="group"
          aria-label={`${title}. Usa las flechas para recorrer los periodos.`}
          tabIndex={0}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
          onBlur={() => setActive(null)}
          onFocus={() => setActive((i) => i ?? points.length - 1)}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (e.key === "Escape") setActive(null);
            if (!step) return;
            e.preventDefault();
            setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length) + step)));
          }}
          className="relative h-44 rounded-sm"
        >
          {[0, 50].map((y) => (
            <div key={y} aria-hidden className="absolute inset-x-0 border-t border-line" style={{ top: `${y}%` }} />
          ))}
          <div aria-hidden className="absolute inset-0 flex border-b border-line-strong">
            {points.map((p, i) => (
              <div
                key={p.key}
                className={cx("flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 px-px", active === i && "bg-brand-soft/60")}
              >
                {p.values.map((v, s) => (
                  <div
                    key={series[s]!.name}
                    className="w-full max-w-6 rounded-t transition-opacity"
                    style={{
                      height: v > 0 ? `max(2px, ${(v / top) * 100}%)` : 0,
                      background: COLORS[series[s]!.color],
                      opacity: active === null || active === i ? 1 : 0.55,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
          {current && active !== null && (
            <div
              role="status"
              className="pointer-events-none absolute bottom-[calc(100%-1.5rem)] z-10 w-max max-w-52 rounded-md border border-line bg-surface px-3 py-2 shadow-pop"
              style={
                active < points.length / 2
                  ? { left: `${(active / points.length) * 100}%` }
                  : { right: `${((points.length - 1 - active) / points.length) * 100}%` }
              }
            >
              <p className="text-xs text-muted">{current.label}</p>
              {current.values.map((v, s) => (
                <p key={series[s]!.name} className="mt-0.5 flex items-center gap-2">
                  {series.length > 1 && (
                    <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: COLORS[series[s]!.color] }} />
                  )}
                  <strong className="num font-bold">{show(v)}</strong>
                  {series.length > 1 && <span className="text-muted">{series[s]!.name}</span>}
                </p>
              ))}
              {current.note && <p className="text-xs text-muted">{current.note}</p>}
            </div>
          )}
        </div>
        <div aria-hidden className="col-start-2 mt-1.5 flex text-xs text-muted">
          {points.map((p, i) => (
            <span key={p.key} className="flex min-w-0 flex-1 justify-center overflow-visible whitespace-nowrap">
              {(points.length - 1 - i) % every === 0 ? p.tick : ""}
            </span>
          ))}
        </div>
      </div>
      <details className="mt-3 text-[13px]">
        <summary className="w-fit font-medium text-muted hover:text-ink">Ver como tabla</summary>
        <div className="scroll-thin mt-2 max-h-64 overflow-auto rounded-md border border-line">
          <table className="table-list">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th>Periodo</th>
                {series.map((s) => (
                  <th key={s.name} className="text-right">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.key}>
                  <td>{p.label}</td>
                  {p.values.map((v, s) => (
                    <td key={series[s]!.name} className="num text-right">
                      {show(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export type Bar = { key: string; label: string; value: number; note?: string; href?: string };

/** Barras horizontales con el valor siempre a la vista. */
export function BarList({ bars, format }: { bars: Bar[]; format: Format }) {
  const show = useFormat(format);
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <ul className="space-y-3">
      {bars.map((b) => (
        <li key={b.key}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate font-medium">
              {b.href ? (
                <Link href={b.href} className="hover:underline">
                  {b.label}
                </Link>
              ) : (
                b.label
              )}
              {b.note && <span className="ml-2 text-[13px] font-normal text-muted">{b.note}</span>}
            </span>
            <span className="num shrink-0 font-semibold">{show(b.value)}</span>
          </div>
          <div aria-hidden className="mt-1.5 h-2 rounded-r bg-sunken">
            <div className="h-full rounded-r" style={{ width: `${(b.value / max) * 100}%`, minWidth: b.value ? 2 : 0, background: COLORS.marca }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
