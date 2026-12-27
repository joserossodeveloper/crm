"use client";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import type { SearchHit } from "@/server/queries/crm";
import { cx } from "./ui";
import { useTenantPath } from "./link";

export function useDebounced<T>(value: T, ms = 200): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

type Results = Record<"contactos" | "empresas" | "negocios", SearchHit[]>;
const GROUPS = [
  ["contactos", "Contactos"],
  ["empresas", "Empresas"],
  ["negocios", "Negocios"],
] as const;

export function GlobalSearch() {
  const router = useRouter();
  const to = useTenantPath();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const query = useDebounced(text.trim());
  const { data } = useSWR<Results>(open && query.length > 1 ? to(`/api/buscar?q=${encodeURIComponent(query)}`) : null, fetcher, {
    keepPreviousData: true,
  });
  const hits = data ? GROUPS.flatMap(([key]) => data[key].map((hit) => ({ ...hit, href: `/${key}/${hit.id}` }))) : [];
  const showing = open && query.length > 1 && !!data;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, []);

  const go = (href: string) => {
    setOpen(false);
    setText("");
    input.current?.blur();
    router.push(to(href));
  };

  let position = -1;
  return (
    <div ref={box} className="relative w-full max-w-xl">
      <Search size={17} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Buscar en el CRM"
        aria-expanded={showing}
        aria-controls={listId}
        aria-activedescendant={showing && hits[index] ? `${listId}-${index}` : undefined}
        autoComplete="off"
        placeholder="Buscar cliente, empresa o negocio"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setIndex(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setIndex((i) => (hits.length ? (i + step + hits.length) % hits.length : 0));
          }
          if (e.key === "Enter" && showing && hits[index]) go(hits[index].href);
        }}
        className="w-full rounded-md bg-canvas py-2 pr-16 pl-9 placeholder:text-muted"
      />
      <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-line-strong px-1.5 text-[11px] text-muted lg:block">
        Ctrl K
      </kbd>
      {showing && (
        <div id={listId} role="listbox" aria-label="Resultados" className="scroll-thin absolute inset-x-0 top-full z-30 mt-1 max-h-[70dvh] overflow-y-auto rounded-md border border-line bg-surface py-1.5 shadow-pop">
          {hits.length === 0 && <p className="px-4 py-3 text-muted">Nada coincide con “{query}”.</p>}
          {GROUPS.map(([key, label]) =>
            data[key].length ? (
              <div key={key} role="group" aria-label={label}>
                <p className="px-4 pt-2 pb-1 text-xs font-semibold text-muted">{label}</p>
                {data[key].map((hit) => {
                  const i = ++position;
                  return (
                    <div
                      key={hit.id}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === index}
                      onPointerEnter={() => setIndex(i)}
                      onClick={() => go(`/${key}/${hit.id}`)}
                      className={cx("cursor-pointer px-4 py-2", i === index && "bg-brand-soft")}
                    >
                      <span className="font-medium">{hit.label}</span>
                      {hit.detail && <span className="ml-2 text-muted">{hit.detail}</span>}
                    </div>
                  );
                })}
              </div>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}
