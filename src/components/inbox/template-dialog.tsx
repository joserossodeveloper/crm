"use client";
import Link from "@/components/link";
import { useState } from "react";
import type { WaTemplate } from "@/db/schema";
import { TEMPLATE_CATEGORY_LABELS } from "@/lib/labels";
import { renderTemplate, templateButtons, templateFields, unsupportedReason } from "@/lib/whatsapp/templates";
import { sendTemplate } from "@/server/actions/inbox";
import { Dialog, useAction } from "../form";
import { Badge, Button, cx } from "../ui";

const pretty = (name: string) => {
  const text = name.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

type Props = {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  contactName: string;
  templates: WaTemplate[];
  onSent: () => void;
};

export function TemplateDialog(props: Props) {
  return (
    <Dialog open={props.open} onClose={props.onClose} title="Enviar plantilla" wide>
      <Picker {...props} />
    </Dialog>
  );
}

function Picker({ onClose, conversationId, contactName, templates, onSent }: Props) {
  const { run, pending } = useAction();
  const usable = templates.filter((t) => t.status === "APPROVED");
  const [chosen, setChosen] = useState<WaTemplate | undefined>(usable.find((t) => !unsupportedReason(t)));
  const [values, setValues] = useState<Record<string, string>>({ "body.1": contactName.split(" ")[0] ?? "" });

  if (!usable.length) {
    return (
      <div className="py-6 text-center">
        <p className="font-semibold">No tienes plantillas aprobadas</p>
        <p className="mx-auto mt-1 max-w-[50ch] text-muted">Las plantillas son mensajes que Meta revisa antes de que puedas usarlos para iniciar una conversación.</p>
        <Link href="/ajustes/plantillas" className="mt-3 inline-block font-semibold text-brand underline">
          Ir a plantillas
        </Link>
      </div>
    );
  }
  const fields = chosen ? templateFields(chosen) : [];
  const reason = chosen ? unsupportedReason(chosen) : null;
  const complete = fields.every((f) => values[f.key]?.trim());
  return (
    <div className="grid gap-5 md:grid-cols-[15rem_1fr]">
      <ul className="scroll-thin max-h-48 space-y-1 overflow-y-auto md:max-h-96">
        {usable.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              aria-pressed={t.id === chosen?.id}
              onClick={() => setChosen(t)}
              className={cx("w-full rounded-md px-3 py-2 text-left", t.id === chosen?.id ? "bg-brand-soft" : "hover:bg-sunken")}
            >
              <span className="block font-medium">{pretty(t.name)}</span>
              <span className="text-[13px] text-muted">
                {TEMPLATE_CATEGORY_LABELS[t.category] ?? t.category} · {t.language}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {chosen && (
        <div className="min-w-0 space-y-4">
          {fields.map((f) => (
            <label key={f.key} className="block">
              <span className="mb-1 block font-medium">
                {f.section === "header" ? "Título" : f.section === "button" ? "Enlace del botón" : "Dato"} {`{{${f.variable}}}`}
              </span>
              <input
                className="control"
                value={values[f.key] ?? ""}
                placeholder={f.example ? `Por ejemplo: ${f.example}` : undefined}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              />
            </label>
          ))}
          <div>
            <p className="mb-1 font-medium">Así lo verá el cliente</p>
            <div className="rounded-lg bg-canvas p-4">
              <div className="max-w-sm rounded-lg rounded-br-sm bg-bubble px-3 py-2 whitespace-pre-wrap">{renderTemplate(chosen, values)}</div>
              {templateButtons(chosen).map((b) => (
                <div key={b.text} className="mt-1 max-w-sm rounded-lg bg-surface py-2 text-center font-medium text-info">
                  {b.text}
                </div>
              ))}
            </div>
          </div>
          {chosen.category === "MARKETING" && (
            <p className="text-[13px] text-muted">
              <Badge tone="warn">Marketing</Badge> Envíala solo a clientes que aceptaron recibir promociones. Meta cobra este mensaje.
            </p>
          )}
          {reason && <p className="font-medium text-danger">{reason}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancelar</Button>
            <Button
              variant="primary"
              disabled={pending || !!reason || !complete}
              onClick={() =>
                run(
                  () =>
                    sendTemplate({
                      conversationId,
                      templateId: chosen.id,
                      values: Object.fromEntries(fields.map((f) => [f.key, values[f.key] ?? ""])),
                    }),
                  (r) => {
                    if (!r.ok) return;
                    onSent();
                    onClose();
                  },
                )
              }
            >
              {pending ? "Enviando…" : "Enviar plantilla"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
