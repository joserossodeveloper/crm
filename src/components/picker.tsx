"use client";
import { X } from "lucide-react";
import { useId, useState } from "react";
import useSWR from "swr";
import { useTenantPath } from "./link";
import { fetcher } from "@/lib/fetcher";
import type { SearchHit } from "@/server/queries/crm";
import { useDebounced } from "./search";
import { cx } from "./ui";

type Option = { id: string; label: string };

/** Campo para elegir un contacto, empresa o negocio existente escribiendo parte del nombre. */
export function EntityPicker({
  label,
  name,
  type,
  initial,
  hint,
  allowNew,
  exclude,
  onChange,
  className,
  required,
}: {
  label: string;
  name: string;
  type: "contactos" | "empresas" | "negocios";
  initial?: Option | null;
  hint?: string;
  /** Permite escribir un nombre nuevo; se envía en el campo `<name>New`. */
  allowNew?: string;
  exclude?: string;
  onChange?: (option: Option | null) => void;
  className?: string;
  required?: boolean;
}) {
  const id = useId();
  const [chosen, setChosen] = useState<Option | null>(initial ?? null);
  const [text, setText] = useState(initial?.label ?? "");
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const query = useDebounced(chosen ? "" : text.trim());
  const to = useTenantPath();
  const { data } = useSWR<Record<string, SearchHit[]>>(
    open ? to(`/api/buscar?tipo=${type}&q=${encodeURIComponent(query)}`) : null,
    fetcher,
    { keepPreviousData: true },
  );
  const typed = text.trim();
  const isNew = !!allowNew && !chosen && !!typed;
  const options: (Option & { detail?: string; create?: boolean })[] = (data?.[type] ?? []).filter((o) => o.id !== exclude);
  const exact = options.some((o) => o.label.toLowerCase() === typed.toLowerCase());
  if (isNew && !exact) options.push({ id: "", label: `${allowNew} “${typed}”`, create: true });

  const pick = (option: (typeof options)[number]) => {
    const value = option.create ? null : { id: option.id, label: option.label };
    setChosen(value);
    setText(option.create ? typed : option.label);
    setOpen(false);
    onChange?.(value);
  };
  const clear = () => {
    setChosen(null);
    setText("");
    onChange?.(null);
  };

  return (
    <div className={cx("relative min-w-0", className)}>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
        {required && <span className="text-muted"> *</span>}
      </label>
      <input type="hidden" name={name} value={chosen?.id ?? ""} />
      {allowNew && <input type="hidden" name={`${name}New`} value={isNew ? typed : ""} />}
      <div className="relative">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-lista`}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder="Escribe para buscar"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (chosen) {
              setChosen(null);
              onChange?.(null);
            }
            setIndex(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            // Sin elegir una opción no hay relación: se limpia para que no parezca guardado.
            if (!chosen && !allowNew) setText("");
          }}
          onKeyDown={(e) => {
            if (!open) return;
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setIndex((i) => (options.length ? (i + step + options.length) % options.length : 0));
            }
            if (e.key === "Enter" && options[index]) {
              e.preventDefault();
              pick(options[index]);
            }
          }}
          className="control pr-9"
        />
        {text && (
          <button
            type="button"
            aria-label={`Quitar ${label.toLowerCase()}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"
          >
            <X size={15} />
          </button>
        )}
      </div>
      {open && !chosen && data && (
        <ul id={`${id}-lista`} role="listbox" className="scroll-thin absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-line bg-surface py-1 shadow-pop">
          {options.length === 0 && <li className="px-3 py-2 text-muted">Sin resultados.</li>}
          {options.map((o, i) => (
            <li
              key={o.id || "nuevo"}
              role="option"
              aria-selected={i === index}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setIndex(i)}
              className={cx("cursor-pointer px-3 py-2", i === index && "bg-brand-soft", o.create && "font-medium text-brand")}
            >
              {o.label}
              {o.detail && <span className="block text-[13px] text-muted">{o.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      {hint && <p className="mt-1 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}
