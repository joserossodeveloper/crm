"use client";
import { Check, CheckCheck, CircleAlert, Clock, CornerUpLeft, FileText, FlaskConical, MapPin, RotateCcw, StickyNote } from "lucide-react";
import type { ReactNode } from "react";
import { formatTime } from "@/lib/format";
import { MESSAGE_TYPE_LABELS } from "@/lib/whatsapp/rules";
import type { ThreadMessage } from "@/server/queries/inbox";
import { useApp } from "../context";
import { useTenantPath } from "../link";
import { cx, IconButton } from "../ui";

const STATUS: Partial<Record<ThreadMessage["status"], { label: string; icon: ReactNode }>> = {
  pendiente: { label: "Enviando", icon: <Clock size={13} /> },
  enviado: { label: "Enviado", icon: <Check size={14} /> },
  entregado: { label: "Entregado", icon: <CheckCheck size={14} /> },
  leido: { label: "Leído", icon: <CheckCheck size={14} className="text-[#1673b1]" /> },
  fallido: { label: "No se envió", icon: <CircleAlert size={14} className="text-danger" /> },
  simulado: { label: "Simulado, no salió a WhatsApp", icon: <FlaskConical size={13} /> },
};

const LINK = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g;
/** Convierte direcciones en enlaces y respeta los saltos de línea. */
function Text({ children }: { children: string }) {
  return (
    <p className="break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
      {children.split(LINK).map((part, i) =>
        i % 2 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer nofollow" className="text-[#1c5a94] underline underline-offset-2">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  );
}

const size = (bytes: number | null) =>
  bytes ? (bytes > 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`) : "";

function Media({ m }: { m: ThreadMessage }) {
  const src = useTenantPath()(`/api/archivos/${m.mediaId}`);
  if (!m.mediaId) return null;
  if (m.mediaStatus === "error") {
    return (
      <a href={src} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-danger underline">
        <CircleAlert size={16} aria-hidden /> No se pudo descargar. Toca para reintentar.
      </a>
    );
  }
  const alt = m.body ?? MESSAGE_TYPE_LABELS[m.type] ?? "Archivo";
  if (m.type === "image" || m.type === "sticker") {
    return (
      <a href={src} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element -- archivo privado, servido con sesión */}
        <img src={src} alt={alt} loading="lazy" className={cx("rounded object-cover", m.type === "sticker" ? "size-32" : "max-h-72 min-h-24 w-auto max-w-full")} />
      </a>
    );
  }
  if (m.type === "video") return <video controls preload="metadata" src={src} className="max-h-72 max-w-full rounded" />;
  if (m.type === "audio" || m.type === "voice") return <audio controls preload="metadata" src={src} className="w-64 max-w-full" />;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded bg-black/5 px-3 py-2.5 hover:bg-black/8">
      <FileText size={22} aria-hidden className="shrink-0 text-muted" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{m.mediaName ?? "Documento"}</span>
        <span className="text-xs text-muted">{size(m.mediaSize)}</span>
      </span>
    </a>
  );
}

function Content({ m }: { m: ThreadMessage }) {
  if (m.type === "location") {
    const { latitude, longitude } = (m.payload ?? {}) as { latitude?: number; longitude?: number };
    return (
      <a
        href={`https://www.google.com/maps?q=${Number(latitude)},${Number(longitude)}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-2 font-medium underline underline-offset-2"
      >
        <MapPin size={16} aria-hidden /> {m.body ?? "Ver ubicación en el mapa"}
      </a>
    );
  }
  if (m.type === "unsupported") {
    return <p className="text-muted italic">El cliente mandó algo que la API de WhatsApp no entrega. Revísalo con él.</p>;
  }
  const label = m.type === "contacts" || m.type === "order" ? MESSAGE_TYPE_LABELS[m.type] : null;
  return (
    <>
      <Media m={m} />
      {label && <p className="text-xs font-semibold text-muted">{label}</p>}
      {m.body && <Text>{m.body}</Text>}
    </>
  );
}

export const summary = (m: ThreadMessage) => m.body ?? MESSAGE_TYPE_LABELS[m.type] ?? "Mensaje";

export function Bubble({
  message: m,
  quoted,
  contactName,
  onReply,
  onRetry,
}: {
  message: ThreadMessage;
  quoted?: ThreadMessage;
  contactName: string;
  onReply?: () => void;
  onRetry: () => void;
}) {
  const { region } = useApp();
  const out = m.direction === "out";
  const note = m.direction === "nota";
  const status = out ? STATUS[m.status] : undefined;
  const reply = onReply && (
    <IconButton
      label="Responder a este mensaje"
      onClick={onReply}
      className="size-8 self-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden"
    >
      <CornerUpLeft size={15} />
    </IconButton>
  );
  return (
    <div className={cx("group flex gap-1", note ? "justify-center" : out ? "justify-end" : "justify-start")}>
      {out && reply}
      <div className={cx("min-w-0", note ? "w-full max-w-md" : "max-w-[85%] sm:max-w-[75%]")}>
        <div
          className={cx(
            "relative space-y-1.5 rounded-lg px-3 py-2",
            note ? "bg-note" : out ? "rounded-br-sm bg-bubble" : "rounded-bl-sm border border-line bg-surface",
            m.status === "fallido" && "outline outline-danger/50",
          )}
        >
          {note && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-warn">
              <StickyNote size={13} aria-hidden /> Nota interna{m.user && ` de ${m.user}`}
            </p>
          )}
          {quoted && (
            <div className="rounded border-l-2 border-brand bg-black/4 px-2 py-1 text-[13px]">
              <span className="font-semibold">{quoted.direction === "in" ? contactName : "Tú"}</span>
              <span className="line-clamp-2 text-soft">{summary(quoted)}</span>
            </div>
          )}
          <Content m={m} />
          <p className="num flex items-center justify-end gap-1.5 text-[11px] text-muted">
            {m.isAuto && <span>Automático</span>}
            {out && !m.isAuto && m.user && <span className="max-w-32 truncate">{m.user}</span>}
            <time dateTime={new Date(m.createdAt).toISOString()}>{formatTime(m.createdAt, region.timezone)}</time>
            {status && (
              <span title={status.label} className="inline-flex">
                {status.icon}
                <span className="sr-only">{status.label}</span>
              </span>
            )}
          </p>
          {m.reaction && (
            <span className={cx("absolute -bottom-3 rounded-full border border-line bg-surface px-1.5 text-sm leading-6", out ? "left-2" : "right-2")} title="Reacción del cliente">
              {m.reaction}
            </span>
          )}
        </div>
        {m.status === "fallido" && (
          <div className="mt-1 text-[13px] text-danger">
            <p>{m.errorMessage ?? "No se pudo enviar."}</p>
            <button type="button" onClick={onRetry} className="mt-0.5 inline-flex items-center gap-1 font-semibold underline underline-offset-2">
              <RotateCcw size={12} aria-hidden /> Reintentar
            </button>
          </div>
        )}
        {m.reaction && <div className="h-3" />}
      </div>
      {!out && !note && reply}
    </div>
  );
}
