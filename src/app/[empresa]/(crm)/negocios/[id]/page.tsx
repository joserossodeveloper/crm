import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { ConfirmButton, DialogButton } from "@/components/form";
import { DealForm, TaskForm } from "@/components/forms-crm";
import { QuoteLines } from "@/components/record-lists";
import { StageSteps } from "@/components/stage-steps";
import { StartChat } from "@/components/start-chat";
import { TaskList } from "@/components/tasks";
import { Timeline } from "@/components/timeline";
import { Card, DataList, LinkButton, PageHeader } from "@/components/ui";
import { formatDate, formatDay, isoDay, money, timeAgo } from "@/lib/format";
import { deleteDeal } from "@/server/actions/sales";
import { requireUser } from "@/server/auth";
import { getDeal, getStages } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export async function generateMetadata({ params }: PageProps<"/[empresa]/negocios/[id]">): Promise<Metadata> {
  await requireUser();
  return { title: (await getDeal((await params).id))?.title ?? "Negocio" };
}

export default async function DealPage({ params }: PageProps<"/[empresa]/negocios/[id]">) {
  const user = await requireUser();
  const deal = await getDeal((await params).id);
  if (!deal) notFound();
  const [stages, settings] = await Promise.all([getStages(), getSettings()]);
  const contact = deal.contact ? { id: deal.contact.id, label: deal.contact.name } : null;
  const company = deal.company ? { id: deal.company.id, label: deal.company.name } : null;
  const quoteParams = new URLSearchParams({ negocio: deal.id, ...(contact && { contacto: contact.id }) });
  return (
    <>
      <PageHeader
        back={{ href: "/negocios", label: "Negocios" }}
        title={deal.title}
        description={<span className="num text-lg font-semibold text-ink">{money(deal.amount, settings)}</span>}
      >
        {user.role === "admin" && (
          <ConfirmButton
            variant="danger"
            label={<><Trash2 size={15} aria-hidden /> Eliminar</>}
            title="Eliminar negocio"
            description={<>Se borrarán <strong>{deal.title}</strong>, sus tareas y su historial. No se puede deshacer.</>}
            confirm="Eliminar negocio"
            action={deleteDeal.bind(null, { id: deal.id })}
          />
        )}
        <DialogButton title="Editar negocio" label={<><Pencil size={15} aria-hidden /> Editar</>}>
          <DealForm deal={deal} stages={stages} contact={contact} company={company} />
        </DialogButton>
        {deal.contact && (deal.contact.phone || deal.contact.waUserId) && <StartChat contactId={deal.contact.id}>WhatsApp</StartChat>}
      </PageHeader>

      <StageSteps dealId={deal.id} stages={stages} current={deal.stageId} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <div className="grid gap-4">
          <Card title="Datos">
            <DataList
              items={[
                ["Contacto", contact && <Link className="font-medium text-brand hover:underline" href={`/contactos/${contact.id}`}>{contact.label}</Link>],
                ["Empresa", company && <Link className="font-medium text-brand hover:underline" href={`/empresas/${company.id}`}>{company.label}</Link>],
                ["Responsable", deal.owner?.name ?? "Sin asignar"],
                ["Cierre previsto", !deal.closedAt && formatDay(deal.expectedClose)],
                ["Cerrado", deal.closedAt && formatDate(deal.closedAt, settings.timezone)],
                ["Motivo", deal.lostReason],
                ["En esta etapa", timeAgo(deal.stageChangedAt).replace(/^hace /, "desde hace ")],
                ["Creado", formatDate(deal.createdAt, settings.timezone)],
                ["Notas", deal.notes && <span className="whitespace-pre-wrap">{deal.notes}</span>],
              ]}
            />
          </Card>
          <Card
            flush
            title="Tareas pendientes"
            action={
              <DialogButton size="sm" variant="ghost" title="Nueva tarea" label={<><Plus size={15} aria-hidden /> Tarea</>}>
                <TaskForm contact={contact} deal={{ id: deal.id, label: deal.title }} />
              </DialogButton>
            }
          >
            {deal.tasks.length ? <TaskList tasks={deal.tasks} compact /> : <p className="px-4 py-4 text-muted">Define el siguiente paso para que esta venta no se enfríe.</p>}
          </Card>
          <Card
            flush
            title="Cotizaciones"
            action={
              <LinkButton size="sm" variant="ghost" href={`/cotizaciones/nueva?${quoteParams}`}>
                <Plus size={15} aria-hidden /> Cotización
              </LinkButton>
            }
          >
            <QuoteLines quotes={deal.quotes} region={settings} today={isoDay(new Date(), settings.timezone)} />
          </Card>
        </div>
        <Timeline entries={deal.history} target={{ dealId: deal.id, contactId: contact?.id }} />
      </div>
    </>
  );
}
