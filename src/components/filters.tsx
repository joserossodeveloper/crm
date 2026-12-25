"use client";
import { Search } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cx } from "./ui";

/** Filtros que viven en la dirección de la página: se pueden compartir y sobreviven al recargar. */
export function useFilter() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("pagina");
    start(() => router.replace(`${path}${next.size ? `?${next}` : ""}`, { scroll: false }));
  };
  return { params, set, pending };
}

export function FilterSearch({ placeholder }: { placeholder: string }) {
  const { params, set, pending } = useFilter();
  const [text, setText] = useState(params.get("q") ?? "");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div className="relative min-w-0 flex-1 basis-56">
      <Search size={16} aria-hidden className={cx("absolute top-1/2 left-3 -translate-y-1/2 text-muted", pending && "opacity-40")} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          const value = e.target.value;
          setText(value);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => set("q", value.trim()), 300);
        }}
        className="control pl-9"
      />
    </div>
  );
}

export function FilterSelect({ name, label, options }: { name: string; label: string; options: [string, string][] }) {
  const { params, set } = useFilter();
  const value = params.get(name) ?? "";
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => set(name, e.target.value)}
      className={cx("control w-auto max-w-52 flex-1 sm:flex-none", value && "border-brand bg-brand-soft font-medium")}
    >
      <option value="">{label}</option>
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}
