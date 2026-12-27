"use client";
import { ArrowLeft, CircleCheck, FlaskConical, PanelRight, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { dayLabel, isoDay } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { markRead, resend, updateConversation } from "@/server/actions/inbox";
import type { Thread, ThreadMessage } from "@/server/queries/inbox";
import { useApp } from "../context";
import Link, { useTenantPath } from "../link";
import { Dialog, useAction } from "../form";
import { Avatar, Button, cx, IconButton } from "../ui";
import { Composer } from "./composer";
import { ContactPanel } from "./contact-panel";
import { ErrorNote, type InboxData } from "./inbox";
import { Bubble } from "./message";

type Props = {
  id: string;
  data: InboxData;
  onBack: () => void;
  onChange: () => void;
  onSimulate: (who: { name: string; phone: string }) => void;
};

export function Conversation({ id, data, onBack, onChange, onSimulate }: Props) {
  const { region, team, waConnected } = useApp();
  const { run, pending } = useAction();
  const { data: thread, error, mutate } = useSWR<Thread>(useTenantPath()(`/api/bandeja/${id}`), fetcher, { refreshInterval: 4000, dedupingInterval: 300 });
  const [sending, setSending] = useState<ThreadMessage[]>([]);
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [panel, setPanel] = useState(false);
  const refresh = useCallback(async () => {
    await mutate();
    onChange();
  }, [mutate, onChange]);

  const unread = thread?.unread ?? 0;
  useEffect(() => {
    if (!unread) return;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void markRead({ conversationId: id }).then(refresh, () => {});
    };
    read();
    // Si la pestaña estaba oculta, se marca como leído cuando la persona vuelve.
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [unread, id, refresh]);

  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const count = (thread?.messages.length ?? 0) + sending.length;
  const lastId = thread?.messages.at(-1)?.id;
  useEffect(() => {
    const el = scroller.current;
    if (el && (atBottom.current || sending.length)) el.scrollTop = el.scrollHeight;
  }, [count, lastId, sending.length]);

  if (error && !thread) {
    return (
      <ErrorNote onRetry={() => void mutate()}>
        No se pudo abrir esta conversación. Puede que alguien haya borrado el contacto.
      </ErrorNote>
    );
  }
  if (!thread) return <ErrorNote>Cargando conversación…</ErrorNote>;

  const { contact } = thread;
  const byId = new Map(thread.messages.map((m) => [m.id, m]));
  const messages = [...thread.messages, ...sending];
  const panelContent = <ContactPanel thread={thread} data={data} onChange={refresh} />;

  return (
    <>
      <section aria-label={`Conversación con ${contact.name}`} className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 items-center gap-2 border-b border-line bg-surface px-2 py-2 md:px-4">
          <IconButton label="Volver a la lista" onClick={onBack} className="md:hidden">
            <ArrowLeft size={19} />
          </IconButton>
          <Link href={`/contactos/${contact.id}`} className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar name={contact.name} size={36} />
            <span className="min-w-0">
              <span className="block truncate font-semibold">{contact.name}</span>
              <span className="num block truncate text-[13px] text-muted">
                {contact.phone ? formatPhone(contact.phone) : contact.username ? `@${contact.username}` : "Número oculto"}
              </span>
            </span>
          </Link>
          {!waConnected && contact.phone && (
            <IconButton label="Simular respuesta del cliente" onClick={() => onSimulate({ name: contact.name, phone: contact.phone! })}>
              <FlaskConical size={18} />
            </IconButton>
          )}
          <select
            aria-label="Conversación asignada a"
            className="control hidden w-auto max-w-44 sm:block"
            value={thread.assigneeId ?? ""}
            disabled={pending}
            onChange={(e) => {
              const assigneeId = e.target.value || null;
              run(() => updateConversation({ conversationId: id, assigneeId }), () => void refresh());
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
            size="sm"
            className="max-sm:hidden"
            disabled={pending}
            onClick={() =>
              run(() => updateConversation({ conversationId: id, status: thread.status === "abierta" ? "cerrada" : "abierta" }), () => void refresh())
            }
          >
            {thread.status === "abierta" ? (
              <>
                <CircleCheck size={15} aria-hidden /> Cerrar
              </>
            ) : (
              <>
                <RotateCcw size={15} aria-hidden /> Reabrir
              </>
            )}
          </Button>
          <IconButton label="Datos del contacto" className="xl:hidden" onClick={() => setPanel(true)}>
            <PanelRight size={18} />
          </IconButton>
        </header>

        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="scroll-thin flex-1 overflow-y-auto px-3 py-4 md:px-6"
        >
          {thread.truncated && <p className="mb-4 text-center text-[13px] text-muted">Se muestran los últimos 300 mensajes.</p>}
          {messages.length === 0 && (
            <p className="mx-auto mt-10 max-w-[46ch] text-center text-muted">
              Todavía no hay mensajes. WhatsApp pide que el primer contacto de la empresa sea con una plantilla aprobada.
            </p>
          )}
          <ol className="mx-auto flex max-w-3xl flex-col gap-1.5">
            {messages.map((m, i) => {
              const day = isoDay(new Date(m.createdAt), region.timezone);
              const previous = messages[i - 1];
              const newDay = !previous || isoDay(new Date(previous.createdAt), region.timezone) !== day;
              return (
                <li key={m.id} className={cx(previous && previous.direction !== m.direction && !newDay && "mt-2")}>
                  {newDay && (
                    <p className="my-3 text-center">
                      <span className="rounded bg-[#dfe6e2] px-2.5 py-1 text-xs font-medium text-soft">{dayLabel(m.createdAt, region.timezone)}</span>
                    </p>
                  )}
                  <Bubble
                    message={m}
                    quoted={m.replyToId ? byId.get(m.replyToId) : undefined}
                    contactName={contact.name}
                    onReply={m.direction !== "nota" && m.status !== "pendiente" ? () => setReplyTo(m) : undefined}
                    onRetry={() =>
                      run(
                        () => resend({ messageId: m.id }),
                        () => void refresh(),
                      )
                    }
                  />
                </li>
              );
            })}
          </ol>
        </div>

        <Composer
          thread={thread}
          data={data}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onOptimistic={(m) => setSending((list) => [...list, m])}
          onSettled={async (tempId) => {
            await refresh();
            setSending((list) => list.filter((m) => m.id !== tempId));
          }}
        />
      </section>
      <aside aria-label="Datos del contacto" className="scroll-thin hidden w-80 shrink-0 overflow-y-auto border-l border-line bg-surface xl:block">
        {panelContent}
      </aside>
      <Dialog open={panel} onClose={() => setPanel(false)} title="Datos del contacto">
        <div className="-mx-5 -my-4">{panelContent}</div>
      </Dialog>
    </>
  );
}
