import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { DialogButton } from "@/components/form";
import { SyncButton, TemplateForm } from "@/components/settings/templates";
import { Badge, Card, EmptyState, PageHeader, type Tone } from "@/components/ui";
import { TEMPLATE_CATEGORY_LABELS, TEMPLATE_REJECTIONS, TEMPLATE_STATUS_LABELS } from "@/lib/labels";
import { templateBody, templateButtons, templateFooter, templateHeader, unsupportedReason } from "@/lib/whatsapp/templates";
import { requireUser } from "@/server/auth";
import { getTemplates } from "@/server/queries/inbox";
import { getSettings } from "@/server/settings";
import { isConnected, readConfig } from "@/server/whatsapp/config";

export const metadata: Metadata = { title: "Plantillas" };

const TONES: Record<string, Tone> = { APPROVED: "brand", PENDING: "warn", IN_APPEAL: "warn", REJECTED: "danger", PAUSED: "alert", DISABLED: "danger" };
const FORMATS: Record<string, string> = { IMAGE: "Imagen", VIDEO: "Video", DOCUMENT: "Documento", LOCATION: "Ubicación" };

export default async function TemplatesPage() {
  const user = await requireUser();
  const [templates, settings] = await Promise.all([getTemplates(), getSettings()]);
  const connected = isConnected(readConfig(settings));
  const create = user.role === "admin" && (
    <DialogButton variant="primary" wide title="Nueva plantilla" label={<><Plus size={16} aria-hidden /> Nueva plantilla</>}>
      <TemplateForm />
    </DialogButton>
  );
  return (
    <>
      <PageHeader
        title="Plantillas"
        description="Mensajes aprobados por Meta. Son la única forma de escribirle a un cliente cuando pasaron más de 24 horas desde su último mensaje."
      >
        {connected && <SyncButton />}
        {create}
      </PageHeader>
      {templates.length === 0 ? (
        <Card>
          <EmptyState title="No tienes plantillas" action={create || undefined}>
            Crea una para recordar citas, avisar de pedidos o retomar una conversación.
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid items-start gap-4 lg:grid-cols-2">
          {templates.map((t) => {
            const header = templateHeader(t);
            const reason = unsupportedReason(t);
            return (
              <li key={t.id} className="card min-w-0 p-4">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 font-semibold break-all">{t.name}</h2>
                  <Badge tone={TONES[t.status]}>{TEMPLATE_STATUS_LABELS[t.status] ?? t.status}</Badge>
                </div>
                <p className="text-[13px] text-muted">
                  {TEMPLATE_CATEGORY_LABELS[t.category] ?? t.category} · {t.language}
                  {t.isDemo && " · de prueba"}
                </p>
                <div className="mt-3 rounded-lg bg-canvas p-3">
                  <div className="rounded-lg rounded-br-sm bg-bubble px-3 py-2 break-words whitespace-pre-wrap">
                    {header && <p className="mb-1 font-semibold">{header.format === "TEXT" ? header.text : `[${FORMATS[header.format] ?? header.format}]`}</p>}
                    {templateBody(t)}
                    {templateFooter(t) && <p className="mt-1 text-[13px] text-muted">{templateFooter(t)}</p>}
                  </div>
                  {templateButtons(t).map((b) => (
                    <p key={b.text} className="mt-1 rounded-lg bg-surface py-1.5 text-center font-medium text-info">
                      {b.text}
                    </p>
                  ))}
                </div>
                {t.rejectedReason && <p className="mt-2 text-[13px] font-medium text-danger">{TEMPLATE_REJECTIONS[t.rejectedReason] ?? `Motivo de Meta: ${t.rejectedReason}`}</p>}
                {reason && <p className="mt-2 text-[13px] text-warn">{reason}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
