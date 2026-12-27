"use client";
import { FileText, Paperclip, SendHorizontal, StickyNote, X, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { timeLeft } from "@/lib/whatsapp/window-label";
import { ACCEPTED_MIMES, checkMedia } from "@/lib/whatsapp/rules";
import { addNote, sendText } from "@/server/actions/inbox";
import type { Thread, ThreadMessage } from "@/server/queries/inbox";
import { useApp } from "../context";
import { useTenantPath } from "../link";
import { useToast } from "../toast";
import { Button, cx, IconButton } from "../ui";
import type { InboxData } from "./inbox";
import { summary } from "./message";
import { TemplateDialog } from "./template-dialog";

type Props = {
  thread: Thread;
  data: InboxData;
  replyTo: ThreadMessage | null;
  onCancelReply: () => void;
  onOptimistic: (m: ThreadMessage) => void;
  onSettled: (tempId: string) => Promise<void>;
};

export function Composer({ thread, data, replyTo, onCancelReply, onOptimistic, onSettled }: Props) {
  const { user } = useApp();
  const toast = useToast();
  const to = useTenantPath();
  const [text, setText] = useState("");
  const [note, setNote] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [pick, setPick] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const sent = useRef(0);

  // La ventana de 24 horas puede cerrarse con la conversación abierta.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const closes = thread.windowClosesAt ? new Date(thread.windowClosesAt).getTime() : 0;
  const open = closes > now;
  const canWrite = open || note;

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text, canWrite]);
  useEffect(() => {
    if (replyTo) input.current?.focus();
  }, [replyTo]);

  const command = !note && /^\/(\S*)$/.exec(text);
  const suggestions = command ? data.quickReplies.filter((q) => q.shortcut.startsWith(command[1]!.toLowerCase())).slice(0, 6) : [];
  const insertReply = (body: string) => {
    setText(body.replaceAll("{nombre}", thread.contact.name.split(" ")[0] ?? ""));
    setPick(0);
    input.current?.focus();
  };

  const chooseFile = (f: File | undefined) => {
    if (!f) return;
    const check = checkMedia(f.type, f.size);
    if ("error" in check) toast(check.error, "error");
    else setFile(f);
  };

  const send = async () => {
    const body = text.trim();
    if (busy || (!body && !file)) return;
    const reply = replyTo;
    const attached = file;
    const temp = {
      id: `temp-${++sent.current}`,
      direction: note ? "nota" : "out",
      type: "text",
      body: attached ? `📎 ${attached.name}${body ? `\n${body}` : ""}` : body,
      payload: null,
      status: "pendiente",
      errorMessage: null,
      templateName: null,
      reaction: null,
      replyToId: reply?.id ?? null,
      isAuto: false,
      isSimulated: false,
      createdAt: new Date(),
      user: user.name,
      mediaId: null,
      mediaMime: null,
      mediaName: null,
      mediaSize: null,
      mediaStatus: null,
    } satisfies ThreadMessage;
    onOptimistic(temp);
    setText("");
    setFile(null);
    onCancelReply();
    setBusy(!!attached);
    const error = await deliver(body, attached, reply?.id).catch(() => "No hay conexión con el servidor. Inténtalo de nuevo.");
    setBusy(false);
    if (error) {
      toast(error, "error");
      // No se guardó: se devuelve el texto para no perderlo.
      setText((t) => t || body);
      if (attached) setFile(attached);
    }
    await onSettled(temp.id);
    input.current?.focus();
  };

  /** Devuelve un error solo si el mensaje no llegó a guardarse. */
  const deliver = async (body: string, attached: File | null, replyToId?: string): Promise<string | null> => {
    if (note) {
      const r = await addNote({ conversationId: thread.id, body });
      return r.ok ? null : r.error;
    }
    if (attached) {
      const form = new FormData();
      form.set("file", attached);
      form.set("caption", body);
      const res = await fetch(to(`/api/bandeja/${thread.id}/archivo`), { method: "POST", body: form });
      return res.ok ? null : (((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "No se pudo enviar el archivo.");
    }
    const r = await sendText({ conversationId: thread.id, body, replyToId });
    if (!r.ok) return r.error;
    return null;
  };

  return (
    <div className={cx("border-t border-line px-3 py-2.5 md:px-4", note ? "bg-note" : "bg-surface")}>
      <div className="mx-auto max-w-3xl">
        {replyTo && !note && (
          <div className="mb-2 flex items-center gap-2 rounded border-l-2 border-brand bg-canvas px-2.5 py-1.5 text-[13px]">
            <span className="min-w-0 flex-1 truncate">
              <strong>Respondes a:</strong> {summary(replyTo)}
            </span>
            <IconButton label="Quitar respuesta" className="size-7" onClick={onCancelReply}>
              <X size={14} />
            </IconButton>
          </div>
        )}
        {file && (
          <div className="mb-2 flex items-center gap-2 rounded bg-canvas px-2.5 py-1.5 text-[13px]">
            <FileText size={15} aria-hidden className="text-muted" />
            <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
            <IconButton label="Quitar archivo" className="size-7" onClick={() => setFile(null)}>
              <X size={14} />
            </IconButton>
          </div>
        )}

        {!canWrite ? (
          <div className="flex flex-wrap items-center justify-between gap-3 py-1">
            <p className="max-w-[58ch] flex-1 basis-64 text-soft">
              {thread.windowClosesAt
                ? "Pasaron más de 24 horas desde su último mensaje. WhatsApp solo permite retomar con una plantilla aprobada."
                : thread.messages.some((m) => m.direction === "in")
                  ? "Los mensajes de este chat son de prueba. Para escribirle de verdad, WhatsApp pide iniciar con una plantilla aprobada."
                  : "Este cliente aún no te ha escrito. WhatsApp pide iniciar con una plantilla aprobada."}
            </p>
            <div className="flex gap-2">
              <Button onClick={() => setNote(true)}>
                <StickyNote size={15} aria-hidden /> Nota
              </Button>
              <Button variant="primary" onClick={() => setTemplates(true)}>
                Enviar plantilla
              </Button>
            </div>
          </div>
        ) : (
          <div className="relative">
            {suggestions.length > 0 && (
              <ul role="listbox" aria-label="Respuestas rápidas" className="absolute inset-x-0 bottom-full z-10 mb-2 overflow-hidden rounded-md border border-line bg-surface py-1 shadow-pop">
                {suggestions.map((q, i) => (
                  <li
                    key={q.id}
                    role="option"
                    aria-selected={i === pick}
                    onMouseEnter={() => setPick(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertReply(q.body);
                    }}
                    className={cx("cursor-pointer px-3 py-2", i === pick && "bg-brand-soft")}
                  >
                    <span className="font-semibold">/{q.shortcut}</span> <span className="text-muted">{q.body.slice(0, 90)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-end gap-1.5">
              {!note && (
                <>
                  <IconButton label="Adjuntar archivo" onClick={() => picker.current?.click()} disabled={busy}>
                    <Paperclip size={18} />
                  </IconButton>
                  <input
                    ref={picker}
                    type="file"
                    accept={ACCEPTED_MIMES}
                    className="sr-only"
                    tabIndex={-1}
                    aria-label="Archivo para enviar"
                    onChange={(e) => {
                      chooseFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </>
              )}
              <textarea
                ref={input}
                rows={1}
                aria-label={note ? "Nota interna" : "Mensaje"}
                placeholder={note ? "Nota interna: el cliente no la verá" : data.quickReplies.length ? "Mensaje, o / para respuestas rápidas" : "Escribe un mensaje"}
                value={text}
                maxLength={4096}
                onChange={(e) => {
                  setText(e.target.value);
                  setPick(0);
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.files[0];
                  if (pasted && !note) {
                    e.preventDefault();
                    chooseFile(pasted);
                  }
                }}
                onKeyDown={(e) => {
                  if (suggestions.length) {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      setPick((p) => (p + (e.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length);
                      return;
                    }
                    if (e.key === "Enter" || e.key === "Tab") {
                      e.preventDefault();
                      insertReply(suggestions[pick]!.body);
                      return;
                    }
                  }
                  // En pantallas táctiles, Enter hace un salto de línea y se envía con el botón.
                  const touch = window.matchMedia("(pointer: coarse)").matches;
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !touch) {
                    e.preventDefault();
                    void send();
                  }
                }}
                className="control max-h-40 flex-1 resize-none"
              />
              <Button variant="primary" className="px-3" aria-label={note ? "Guardar nota" : "Enviar"} disabled={busy || (!text.trim() && !file)} onClick={() => void send()}>
                <SendHorizontal size={18} />
              </Button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium text-muted">
              <button type="button" aria-pressed={note} onClick={() => setNote((n) => !n)} className={cx("inline-flex items-center gap-1 hover:text-ink", note && "text-warn")}>
                <StickyNote size={14} aria-hidden /> {note ? "Escribir al cliente" : "Nota interna"}
              </button>
              {!note && (
                <button type="button" onClick={() => setTemplates(true)} className="inline-flex items-center gap-1 hover:text-ink">
                  <Zap size={14} aria-hidden /> Plantilla
                </button>
              )}
              {open && !note && (
                <span className={cx("num ml-auto font-normal", closes - now < 7_200_000 && "text-alert")} title="Después de este tiempo solo podrás enviar plantillas, hasta que el cliente vuelva a escribir.">
                  Quedan {timeLeft(closes - now)} para responder
                </span>
              )}
            </div>
          </div>
        )}
      </div>
      <TemplateDialog
        open={templates}
        onClose={() => setTemplates(false)}
        conversationId={thread.id}
        contactName={thread.contact.name}
        templates={data.templates}
        onSent={() => void onSettled("")}
      />
    </div>
  );
}
