"use client";
import { FlaskConical, Search } from "lucide-react";
import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import useSWR from "swr";
import type { Stage, Tag, WaTemplate } from "@/db/schema";
import { fetcher } from "@/lib/fetcher";
import { shortWhen } from "@/lib/format";
import { simulate } from "@/server/actions/inbox";
import type { InboxFilter, InboxItem } from "@/server/queries/inbox";
import { useApp } from "../context";
import { ActionForm, Dialog, FormActions, Input, Textarea } from "../form";
import { useTenantPath } from "../link";
import { useDebounced } from "../search";
import { Avatar, Button, cx } from "../ui";
import { Conversation } from "./conversation";

export type InboxData = {
  templates: WaTemplate[];
  quickReplies: { id: string; shortcut: string; body: string }[];
  tags: Tag[];
  stages: Stage[];
};

const FILTERS: [InboxFilter, string][] = [
  ["todas", "Abiertas"],
  ["sin_leer", "Sin leer"],
  ["mias", "Mías"],
  ["sin_asignar", "Sin asignar"],
  ["cerradas", "Cerradas"],
];

export function Inbox(props: InboxData) {
  const { region, waConnected, user } = useApp();
  const selected = useSearchParams().get("c");
  const [filter, setFilter] = useState<InboxFilter>("todas");
  const [text, setText] = useState("");
  const [simulating, setSimulating] = useState<{ name: string; phone: string } | null>(null);
  const query = useDebounced(text.trim());
  const to = useTenantPath();
  const { data, error, mutate } = useSWR<InboxItem[]>(to(`/api/bandeja?filtro=${filter}&q=${encodeURIComponent(query)}`), fetcher, {
    refreshInterval: 5000,
    dedupingInterval: 300,
    keepPreviousData: true,
  });
  const select = useCallback(
    (id: string | null) => window.history.pushState(null, "", to(id ? `/bandeja?c=${id}` : "/bandeja")),
    [to],
  );
  const refreshList = useCallback(() => void mutate(), [mutate]);

  return (
    <div className="flex h-[calc(100dvh-56px-57px-env(safe-area-inset-bottom))] flex-col md:h-[calc(100dvh-57px)]">
      {!waConnected && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line bg-warn-soft px-4 py-2 text-warn">
          <p>
            <strong>Modo de simulación.</strong> Nada de lo que escribas sale a WhatsApp todavía.
          </p>
          <span className="flex items-center gap-4 font-semibold">
            <button type="button" className="inline-flex items-center gap-1.5 underline underline-offset-2" onClick={() => setSimulating({ name: "", phone: "" })}>
              <FlaskConical size={14} aria-hidden /> Simular un mensaje
            </button>
            {user.role === "admin" && (
              <Link href="/ajustes/whatsapp" className="underline underline-offset-2">
                Conectar WhatsApp
              </Link>
            )}
          </span>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <section aria-label="Conversaciones" className={cx("w-full shrink-0 flex-col border-r border-line bg-surface md:flex md:w-86", selected ? "hidden" : "flex")}>
          <div className="border-b border-line p-3">
            <h1 className="sr-only">Bandeja de WhatsApp</h1>
            <div className="relative">
              <Search size={16} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input type="search" aria-label="Buscar conversación" placeholder="Nombre o teléfono" value={text} onChange={(e) => setText(e.target.value)} className="control pl-9" />
            </div>
            {!query && (
              <div role="radiogroup" aria-label="Filtrar conversaciones" className="scroll-thin mt-2 flex gap-1 overflow-x-auto">
                {FILTERS.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={filter === key}
                    onClick={() => setFilter(key)}
                    className={cx("rounded px-1.5 py-1 text-[13px] font-medium whitespace-nowrap", filter === key ? "bg-brand-soft text-brand-strong" : "text-muted hover:text-ink")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <ul className="scroll-thin flex-1 overflow-y-auto">
            {error && !data && <li className="p-6 text-center text-muted">No se pudieron cargar las conversaciones. Reintentando…</li>}
            {data?.length === 0 && (
              <li className="p-6 text-center text-muted">
                {query ? `Nada coincide con “${query}”.` : filter === "todas" ? "Aquí aparecerán los mensajes de tus clientes." : "No hay conversaciones en este filtro."}
              </li>
            )}
            {data?.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-current={c.id === selected ? "true" : undefined}
                  onClick={() => select(c.id)}
                  className={cx("flex w-full items-start gap-3 border-b border-line px-3 py-3 text-left hover:bg-sunken", c.id === selected && "bg-brand-soft hover:bg-brand-soft")}
                >
                  <Avatar name={c.name} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cx("truncate", c.unread ? "font-bold" : "font-semibold")}>{c.name}</span>
                      <span className={cx("num shrink-0 text-xs", c.unread ? "font-semibold text-alert" : "text-muted")}>{shortWhen(c.lastMessageAt, region.timezone)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span className={cx("truncate", c.unread ? "text-ink" : "text-muted")}>
                        {c.lastDirection === "out" && "Tú: "}
                        {c.preview ?? "Sin mensajes"}
                      </span>
                      {c.unread > 0 && (
                        <span className="num inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-alert px-1.5 text-[11px] font-bold text-white">
                          {c.unread}
                          <span className="sr-only"> sin leer</span>
                        </span>
                      )}
                    </span>
                    {c.assignee && c.assignee !== user.name && <span className="mt-0.5 block truncate text-xs text-muted">{c.assignee}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {selected ? (
          <Conversation key={selected} id={selected} data={props} onBack={() => select(null)} onChange={refreshList} onSimulate={setSimulating} />
        ) : (
          <div className="hidden flex-1 flex-col items-center justify-center gap-1 p-8 text-center md:flex">
            <p className="font-semibold">Elige una conversación</p>
            <p className="max-w-[44ch] text-muted">También puedes iniciar una desde la ficha de cualquier contacto con teléfono.</p>
          </div>
        )}
      </div>

      <Dialog open={!!simulating} onClose={() => setSimulating(null)} title="Simular mensaje de un cliente">
        {simulating && (
          <ActionForm
            action={simulate}
            onDone={(id) => {
              refreshList();
              if (typeof id === "string") select(id);
            }}
          >
            <p className="text-muted">Entra por el mismo camino que un mensaje real, así que sirve para probar las automatizaciones.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Teléfono" name="phone" type="tel" defaultValue={simulating.phone} required />
              <Input label="Nombre" name="name" defaultValue={simulating.name} />
            </div>
            <Textarea label="Mensaje" name="body" required defaultValue="Hola, quiero más información" />
            <FormActions>Recibir mensaje</FormActions>
          </ActionForm>
        )}
      </Dialog>
    </div>
  );
}

export function ErrorNote({ children, onRetry }: { children: React.ReactNode; onRetry?: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted">
      {children}
      {onRetry && <Button onClick={onRetry}>Volver a intentar</Button>}
    </div>
  );
}
