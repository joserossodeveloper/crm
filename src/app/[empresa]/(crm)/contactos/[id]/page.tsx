import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { ContactStage } from "@/components/badges";
import { ActionForm, ConfirmButton, DialogButton, FormActions } from "@/components/form";
import { ContactForm, DealForm, TaskForm } from "@/components/forms-crm";
import { EntityPicker } from "@/components/picker";
import { DealLines, QuoteLines } from "@/components/record-lists";
import { StartChat } from "@/components/start-chat";
import { TaskList } from "@/components/tasks";
import { Timeline } from "@/components/timeline";
import { Avatar, Card, DataList, LinkButton, Notice, PageHeader, TagChip } from "@/components/ui";
import { formatDate, isoDay } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { deleteContact, mergeContacts } from "@/server/actions/contacts";
import { requireUser } from "@/server/auth";
import { getContact, getStages, getTags } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export async function generateMetadata({ params }: PageProps<"/[empresa]/contactos/[id]">): Promise<Metadata> {
  await requireUser();
  return { title: (await getContact((await params).id))?.name ?? "Contacto" };
}

export default async function ContactPage({ params }: PageProps<"/[empresa]/contactos/[id]">) {
  const user = await requireUser();
  const contact = await getContact((await params).id);
  if (!contact) notFound();
  const [tags, stages, settings] = await Promise.all([getTags(), getStages(), getSettings()]);
  const ref = { id: contact.id, label: contact.name };
  const company = contact.company ? { id: contact.company.id, label: contact.company.name } : null;
  const canChat = !!(contact.phone || contact.waUserId);

  return (
    <>
      <PageHeader
        back={{ href: "/contactos", label: "Contactos" }}
        title={
          <span className="flex items-center gap-3">
            <Avatar name={contact.name} size={44} />
            {contact.name}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2 pt-1">
            <ContactStage stage={contact.stage} />
            {contact.tags.map((t) => (
              <TagChip key={t.id} name={t.name} color={t.color} />
            ))}
          </span>
        }
      >
        <DialogButton title="Editar contacto" label={<><Pencil size={15} aria-hidden /> Editar</>}>
          <ContactForm contact={contact} company={company} tags={tags} selected={contact.tags.map((t) => t.id)} />
        </DialogButton>
        {canChat && <StartChat contactId={contact.id} />}
      </PageHeader>

      {contact.optedOutAt && (
        <div className="mb-4">
          <Notice tone="warn">
            Pidió no recibir más mensajes el {formatDate(contact.optedOutAt, settings.timezone)}. Puedes responderle si te escribe, pero no
            enviarle plantillas.
          </Notice>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <div className="grid gap-4">
          <Card title="Datos">
            <DataList
              items={[
                ["Teléfono", contact.phone && <span className="num">{formatPhone(contact.phone)}</span>],
                ["WhatsApp", contact.waUsername && `@${contact.waUsername}`],
                ["Correo", contact.email && <a className="underline-offset-2 hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a>],
                ["Empresa", contact.company && <Link className="font-medium text-brand underline-offset-2 hover:underline" href={`/empresas/${contact.company.id}`}>{contact.company.name}</Link>],
                ["Cargo", contact.position],
                ["Ciudad", contact.city],
                ["Origen", contact.source],
                ["Responsable", contact.owner?.name ?? "Sin asignar"],
                ["Promociones", contact.marketingOptIn ? "Aceptó recibirlas" : "Sin permiso"],
                ["Creado", formatDate(contact.createdAt, settings.timezone)],
                ["Notas", contact.notes && <span className="whitespace-pre-wrap">{contact.notes}</span>],
              ]}
            />
            {!canChat && <p className="mt-4 text-muted">Agrega un teléfono para poder escribirle por WhatsApp.</p>}
          </Card>
          <Card
            flush
            title="Negocios"
            action={
              <DialogButton size="sm" variant="ghost" title="Nuevo negocio" label={<><Plus size={15} aria-hidden /> Negocio</>}>
                <DealForm stages={stages} contact={ref} company={company} />
              </DialogButton>
            }
          >
            <DealLines deals={contact.deals} region={settings} />
          </Card>
          <Card
            flush
            title="Tareas pendientes"
            action={
              <DialogButton size="sm" variant="ghost" title="Nueva tarea" label={<><Plus size={15} aria-hidden /> Tarea</>}>
                <TaskForm contact={ref} />
              </DialogButton>
            }
          >
            {contact.tasks.length ? <TaskList tasks={contact.tasks} compact /> : <p className="px-4 py-4 text-muted">Sin tareas.</p>}
          </Card>
          <Card
            flush
            title="Cotizaciones"
            action={
              <LinkButton size="sm" variant="ghost" href={`/cotizaciones/nueva?contacto=${contact.id}`}>
                <Plus size={15} aria-hidden /> Cotización
              </LinkButton>
            }
          >
            <QuoteLines quotes={contact.quotes} region={settings} today={isoDay(new Date(), settings.timezone)} />
          </Card>
        </div>

        <div className="grid gap-4">
          <Timeline entries={contact.history} target={{ contactId: contact.id }} />
          <div className="flex flex-wrap justify-end gap-2">
            <DialogButton size="sm" variant="ghost" title="Unir con un duplicado" label="Unir con un duplicado">
              <ActionForm action={mergeContacts}>
                <input type="hidden" name="id" value={contact.id} />
                <p className="text-soft">
                  Elige la otra ficha de esta misma persona. Sus chats, negocios, tareas y notas pasarán a{" "}
                  <strong>{contact.name}</strong> y la ficha duplicada se borrará. No se puede deshacer.
                </p>
                <EntityPicker label="Contacto duplicado" name="duplicateId" type="contactos" exclude={contact.id} />
                <FormActions>Unir contactos</FormActions>
              </ActionForm>
            </DialogButton>
            {user.role === "admin" && (
              <ConfirmButton
                size="sm"
                variant="danger"
                label={<><Trash2 size={15} aria-hidden /> Eliminar</>}
                title="Eliminar contacto"
                description={
                  <>
                    Se borrarán <strong>{contact.name}</strong>, su conversación de WhatsApp, sus tareas y sus notas. Los negocios y
                    cotizaciones se conservan sin contacto. No se puede deshacer.
                  </>
                }
                confirm="Eliminar contacto"
                action={deleteContact.bind(null, { id: contact.id })}
              />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
