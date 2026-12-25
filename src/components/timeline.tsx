"use client";
import { FileText, Mail, Phone, RefreshCw, Trash2, Users } from "lucide-react";
import { useRef, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { ACTIVITY_LABELS } from "@/lib/labels";
import { addActivity, deleteActivity } from "@/server/actions/contacts";
import type { historyOf } from "@/server/queries/crm";
import { useApp } from "./context";
import { useAction } from "./form";
import { Button, Card, cx, IconButton } from "./ui";

type Entry = Awaited<ReturnType<typeof historyOf>>[number];
const ICONS = { nota: FileText, llamada: Phone, reunion: Users, correo: Mail, sistema: RefreshCw } as const;
const KINDS = ["nota", "llamada", "reunion", "correo"] as const;
const PLACEHOLDERS = {
  nota: "Escribe una nota para el equipo",
  llamada: "¿De qué hablaron?",
  reunion: "¿Qué se acordó?",
  correo: "¿Qué se envió o respondió?",
} as const;

export function Timeline({ entries, target }: { entries: Entry[]; target: { contactId?: string; companyId?: string; dealId?: string } }) {
  const { region, user } = useApp();
  const { run, pending } = useAction();
  const [kind, setKind] = useState<(typeof KINDS)[number]>("nota");
  const [body, setBody] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const save = () =>
    body.trim() &&
    run(
      () => addActivity({ ...target, kind, body }),
      (r) => {
        if (r.ok) setBody("");
        input.current?.focus();
      },
    );

  return (
    <Card title="Historial">
      <div className="mb-5">
        <div role="radiogroup" aria-label="Tipo de registro" className="mb-2 flex flex-wrap gap-1">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cx("rounded-md px-2.5 py-1 font-medium", kind === k ? "bg-brand-soft text-brand-strong" : "text-muted hover:text-ink")}
            >
              {ACTIVITY_LABELS[k]}
            </button>
          ))}
        </div>
        <textarea
          ref={input}
          aria-label={PLACEHOLDERS[kind]}
          placeholder={PLACEHOLDERS[kind]}
          value={body}
          rows={2}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
          }}
          className="control resize-y"
        />
        {body.trim() && (
          <div className="mt-2 flex justify-end">
            <Button variant="primary" size="sm" disabled={pending} onClick={save}>
              Guardar {ACTIVITY_LABELS[kind].toLowerCase()}
            </Button>
          </div>
        )}
      </div>
      {entries.length === 0 ? (
        <p className="text-muted">Aún no hay movimientos. Lo que registres aquí lo verá todo el equipo.</p>
      ) : (
        <ol className="space-y-4">
          {entries.map((e) => {
            const Icon = ICONS[e.kind];
            const system = e.kind === "sistema";
            return (
              <li key={e.id} className="group grid grid-cols-[28px_1fr_auto] gap-3">
                <span className={cx("flex size-7 items-center justify-center rounded-full", system ? "bg-canvas text-muted" : "bg-brand-soft text-brand")}>
                  <Icon size={14} aria-hidden />
                </span>
                <div className="min-w-0 pt-0.5">
                  <p className={cx("break-words whitespace-pre-wrap", system && "text-soft")}>{e.body}</p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    {!system && `${ACTIVITY_LABELS[e.kind]} · `}
                    {e.user && `${e.user} · `}
                    {formatDateTime(e.createdAt, region.timezone)}
                  </p>
                </div>
                {!system && (e.userId === user.id || user.role === "admin") && (
                  <IconButton
                    label="Borrar registro"
                    className="size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                    onClick={() => run(() => deleteActivity({ id: e.id }))}
                  >
                    <Trash2 size={14} />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
