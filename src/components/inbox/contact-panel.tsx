"use client";
import { ExternalLink, FileText, Plus } from "lucide-react";
import Link from "@/components/link";
import { useState } from "react";
import { CONTACT_STAGES, type Stage } from "@/db/schema";
import { dayLabel, money } from "@/lib/format";
import { CONTACT_STAGE_LABELS } from "@/lib/labels";
import { updateContact } from "@/server/actions/contacts";
import { updateConversation } from "@/server/actions/inbox";
import type { Thread } from "@/server/queries/inbox";
import { DealStage } from "../badges";
import { useApp } from "../context";
import { Dialog, useAction } from "../form";
import { DealForm, TaskForm } from "../forms-crm";
import { Button, cx, LinkButton, Notice, tagColor } from "../ui";
import type { InboxData } from "./inbox";

export function ContactPanel({ thread, data, onChange }: { thread: Thread; data: InboxData; onChange: () => Promise<void> }) {
  const { region, team } = useApp();
  const { run, pending } = useAction();
  const [dialog, setDialog] = useState<"negocio" | "tarea" | null>(null);
  const { contact } = thread;
  const ref = { id: contact.id, label: contact.name };
  const company = contact.companyId ? { id: contact.companyId, label: contact.company ?? "" } : null;
  const update = (patch: Omit<Parameters<typeof updateContact>[0] & object, "id">) =>
    run(() => updateContact({ id: contact.id, ...patch }), () => void onChange());
  const has = new Set(contact.tags.map((t) => t.id));
  const openDeals = contact.deals.filter((d) => d.kind === "abierta");
  const closed = contact.deals.length - openDeals.length;

  return (
    <div className="divide-y divide-line">
      <div className="space-y-3 p-4">
        {contact.optedOut && <Notice tone="warn">Pidió no recibir más mensajes.</Notice>}
        <div className="sm:hidden">
          <label className="mb-1 block font-medium" htmlFor="asignar-movil">
            Asignada a
          </label>
          <select
            id="asignar-movil"
            className="control"
            value={thread.assigneeId ?? ""}
            onChange={(e) => {
              const assigneeId = e.target.value || null;
              run(() => updateConversation({ conversationId: thread.id, assigneeId }), () => void onChange());
            }}
          >
            <option value="">Sin asignar</option>
            {team.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <Button
            className="mt-2 w-full"
            onClick={() =>
              run(() => updateConversation({ conversationId: thread.id, status: thread.status === "abierta" ? "cerrada" : "abierta" }), () => void onChange())
            }
          >
            {thread.status === "abierta" ? "Cerrar conversación" : "Reabrir conversación"}
          </Button>
        </div>
        <label className="block">
          <span className="mb-1 block font-medium">Etapa del contacto</span>
          <select className="control" value={contact.stage} disabled={pending} onChange={(e) => update({ stage: e.target.value as (typeof CONTACT_STAGES)[number] })}>
            {CONTACT_STAGES.map((s) => (
              <option key={s} value={s}>
                {CONTACT_STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <dl className="space-y-1">
          {contact.company && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Empresa</dt>
              <dd className="text-right">{contact.company}</dd>
            </div>
          )}
          {contact.email && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Correo</dt>
              <dd className="min-w-0 truncate">{contact.email}</dd>
            </div>
          )}
        </dl>
        {contact.notes && <p className="line-clamp-6 whitespace-pre-wrap text-soft">{contact.notes}</p>}
        <Link href={`/contactos/${contact.id}`} className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
          Ver ficha completa <ExternalLink size={13} aria-hidden />
        </Link>
      </div>

      {data.tags.length > 0 && (
        <div className="p-4">
          <h2 className="mb-2 font-semibold">Etiquetas</h2>
          <div className="flex flex-wrap gap-1.5">
            {data.tags.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={has.has(t.id)}
                disabled={pending}
                onClick={() => update({ tagIds: has.has(t.id) ? [...has].filter((x) => x !== t.id) : [...has, t.id] })}
                className={cx(
                  "inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[13px]",
                  has.has(t.id) ? "border-brand bg-brand-soft font-medium" : "border-line text-muted hover:border-line-strong hover:text-ink",
                )}
              >
                <span aria-hidden className="size-2 rounded-full" style={{ background: tagColor(t.color) }} />
                {t.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Negocios</h2>
          <Button size="sm" variant="ghost" onClick={() => setDialog("negocio")}>
            <Plus size={14} aria-hidden /> Nuevo
          </Button>
        </div>
        {openDeals.length ? (
          <ul className="space-y-2">
            {openDeals.map((d) => (
              <li key={d.id}>
                <Link href={`/negocios/${d.id}`} className="block rounded-md border border-line p-2.5 hover:border-line-strong">
                  <span className="block font-medium">{d.title}</span>
                  <span className="mt-1 flex items-center justify-between">
                    <DealStage name={d.stage} kind={d.kind as Stage["kind"]} />
                    <span className="num font-semibold">{money(d.amount, region)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">Sin negocios abiertos.</p>
        )}
        {closed > 0 && <p className="mt-2 text-[13px] text-muted">{closed === 1 ? "1 negocio cerrado" : `${closed} negocios cerrados`} en su ficha.</p>}
        <LinkButton size="sm" className="mt-3 w-full" href={`/cotizaciones/nueva?contacto=${contact.id}${openDeals[0] ? `&negocio=${openDeals[0].id}` : ""}`}>
          <FileText size={14} aria-hidden /> Hacer cotización
        </LinkButton>
      </div>

      <div className="p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Tareas</h2>
          <Button size="sm" variant="ghost" onClick={() => setDialog("tarea")}>
            <Plus size={14} aria-hidden /> Nueva
          </Button>
        </div>
        {contact.tasks.length ? (
          <ul className="space-y-1.5">
            {contact.tasks.map((t) => (
              <li key={t.id}>
                {t.title}
                {t.dueAt && <span className="text-muted"> · {dayLabel(t.dueAt, region.timezone)}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">Sin tareas pendientes.</p>
        )}
      </div>

      <Dialog
        open={dialog !== null}
        onClose={() => {
          setDialog(null);
          void onChange();
        }}
        title={dialog === "tarea" ? "Nueva tarea" : "Nuevo negocio"}
      >
        {dialog === "tarea" ? <TaskForm contact={ref} /> : <DealForm stages={data.stages} contact={ref} company={company} />}
      </Dialog>
    </div>
  );
}
