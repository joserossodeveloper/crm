"use client";
import type { Company, Contact, Deal, Product, Stage, Tag } from "@/db/schema";
import { toLocalInput } from "@/lib/format";
import { CONTACT_STAGE_LABELS, LOST_REASONS, PRIORITY_LABELS, SOURCES, TASK_TYPE_LABELS } from "@/lib/labels";
import { saveCompany, saveContact } from "@/server/actions/contacts";
import { saveDeal, saveProduct, saveTask } from "@/server/actions/sales";
import type { TaskRow } from "@/server/queries/crm";
import { useState } from "react";
import { useApp } from "./context";
import { ActionForm, Checkbox, FormActions, Input, Select, Textarea } from "./form";
import { EntityPicker } from "./picker";
import { tagColor } from "./ui";

type Ref = { id: string; label: string } | null;
const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));

function OwnerSelect({ name = "ownerId", label = "Responsable", value }: { name?: string; label?: string; value?: string | null }) {
  const { team, user } = useApp();
  return (
    <Select label={label} name={name} defaultValue={value === undefined ? user.id : (value ?? "")}>
      <option value="">Sin asignar</option>
      {team.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name}
        </option>
      ))}
    </Select>
  );
}

export function ContactForm({ contact, company, tags, selected = [] }: { contact?: Contact; company?: Ref; tags: Tag[]; selected?: string[] }) {
  return (
    <ActionForm action={saveContact} className="grid gap-4 sm:grid-cols-2">
      {contact && <input type="hidden" name="id" value={contact.id} />}
      <Input label="Nombre" name="name" defaultValue={contact?.name} required className="sm:col-span-2" autoFocus={!contact} />
      <Input label="Teléfono (WhatsApp)" name="phone" type="tel" defaultValue={contact?.phone ?? ""} />
      <Input label="Correo" name="email" type="email" defaultValue={contact?.email ?? ""} />
      <EntityPicker label="Empresa" name="companyId" type="empresas" initial={company} allowNew="Crear empresa" />
      <Input label="Cargo" name="position" defaultValue={contact?.position ?? ""} />
      <Select label="Etapa" name="stage" defaultValue={contact?.stage ?? "nuevo"}>
        {options(CONTACT_STAGE_LABELS)}
      </Select>
      <Select label="¿Cómo llegó?" name="source" defaultValue={contact?.source ?? ""}>
        <option value="">Sin definir</option>
        {contact?.source && !(SOURCES as readonly string[]).includes(contact.source) && <option>{contact.source}</option>}
        {SOURCES.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </Select>
      <OwnerSelect value={contact ? contact.ownerId : undefined} />
      <Input label="Ciudad" name="city" defaultValue={contact?.city ?? ""} />
      {tags.length > 0 && (
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 font-medium">Etiquetas</legend>
          <div className="flex flex-wrap gap-2">
            {tags.map((t) => (
              <label
                key={t.id}
                className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-line-strong px-2.5 py-1.5 has-checked:border-brand has-checked:bg-brand-soft has-focus-visible:outline-2 has-focus-visible:outline-brand"
              >
                <input type="checkbox" name="tags[]" value={t.id} defaultChecked={selected.includes(t.id)} className="sr-only" />
                <span aria-hidden className="size-2 rounded-full" style={{ background: tagColor(t.color) }} />
                {t.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Textarea label="Notas" name="notes" defaultValue={contact?.notes ?? ""} className="sm:col-span-2" />
      <Checkbox
        name="marketingOptIn"
        label="Aceptó recibir promociones por WhatsApp"
        hint="WhatsApp exige tener este permiso antes de enviar plantillas de marketing."
        defaultChecked={contact?.marketingOptIn}
        className="sm:col-span-2"
      />
      <div className="sm:col-span-2">
        <FormActions>{contact ? "Guardar" : "Crear contacto"}</FormActions>
      </div>
    </ActionForm>
  );
}

export function CompanyForm({ company }: { company?: Company }) {
  return (
    <ActionForm action={saveCompany} className="grid gap-4 sm:grid-cols-2">
      {company && <input type="hidden" name="id" value={company.id} />}
      <Input label="Nombre" name="name" defaultValue={company?.name} required className="sm:col-span-2" autoFocus={!company} />
      <Input label="Identificación fiscal" name="taxId" defaultValue={company?.taxId ?? ""} />
      <Input label="Sector" name="industry" defaultValue={company?.industry ?? ""} />
      <Input label="Teléfono" name="phone" type="tel" defaultValue={company?.phone ?? ""} />
      <Input label="Correo" name="email" type="email" defaultValue={company?.email ?? ""} />
      <Input label="Sitio web" name="website" defaultValue={company?.website ?? ""} />
      <Input label="Ciudad" name="city" defaultValue={company?.city ?? ""} />
      <Input label="Dirección" name="address" defaultValue={company?.address ?? ""} className="sm:col-span-2" />
      <OwnerSelect value={company ? company.ownerId : undefined} />
      <Textarea label="Notas" name="notes" defaultValue={company?.notes ?? ""} className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <FormActions>{company ? "Guardar" : "Crear empresa"}</FormActions>
      </div>
    </ActionForm>
  );
}

export function DealForm({
  deal,
  stages,
  contact,
  company,
  stageId,
}: {
  deal?: Deal;
  stages: Stage[];
  contact?: Ref;
  company?: Ref;
  stageId?: string;
}) {
  const { region } = useApp();
  const [stage, setStage] = useState(deal?.stageId ?? stageId ?? stages[0]?.id ?? "");
  const lost = stages.find((s) => s.id === stage)?.kind === "perdida";
  return (
    <ActionForm action={saveDeal} className="grid gap-4 sm:grid-cols-2">
      {deal && <input type="hidden" name="id" value={deal.id} />}
      <Input
        label="¿Qué estás vendiendo?"
        name="title"
        defaultValue={deal?.title}
        required
        className="sm:col-span-2"
        autoFocus={!deal}
      />
      <EntityPicker label="Contacto" name="contactId" type="contactos" initial={contact} />
      <EntityPicker label="Empresa" name="companyId" type="empresas" initial={company} />
      <Input label={`Valor (${region.currency})`} name="amount" type="number" min={0} step="any" inputMode="decimal" defaultValue={deal?.amount ?? ""} />
      <Input label="Cierre previsto" name="expectedClose" type="date" defaultValue={deal?.expectedClose ?? ""} />
      <Select label="Etapa" name="stageId" value={stage} onChange={(e) => setStage(e.target.value)}>
        {stages.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>
      <OwnerSelect value={deal ? deal.ownerId : undefined} />
      {lost && <LostReason value={deal?.lostReason} className="sm:col-span-2" />}
      <Textarea label="Notas" name="notes" defaultValue={deal?.notes ?? ""} className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <FormActions>{deal ? "Guardar" : "Crear negocio"}</FormActions>
      </div>
    </ActionForm>
  );
}

export function LostReason({ value, className }: { value?: string | null; className?: string }) {
  return (
    <Select label="¿Por qué se perdió?" name="lostReason" defaultValue={value ?? ""} className={className}>
      <option value="">Sin definir</option>
      {value && !(LOST_REASONS as readonly string[]).includes(value) && <option>{value}</option>}
      {LOST_REASONS.map((r) => (
        <option key={r}>{r}</option>
      ))}
    </Select>
  );
}

export function TaskForm({ task, contact, deal, onDone }: { task?: TaskRow; contact?: Ref; deal?: Ref; onDone?: () => void }) {
  const { region } = useApp();
  const contactRef = task ? (task.contactId ? { id: task.contactId, label: task.contact ?? "" } : null) : contact;
  const dealRef = task ? (task.dealId ? { id: task.dealId, label: task.deal ?? "" } : null) : deal;
  return (
    <ActionForm action={saveTask} onDone={onDone} className="grid gap-4 sm:grid-cols-2">
      {task && <input type="hidden" name="id" value={task.id} />}
      <Input label="¿Qué hay que hacer?" name="title" defaultValue={task?.title} required className="sm:col-span-2" autoFocus={!task} />
      <Select label="Tipo" name="type" defaultValue={task?.type ?? "llamada"}>
        {options(TASK_TYPE_LABELS)}
      </Select>
      <Input label="Fecha y hora" name="dueAt" type="datetime-local" defaultValue={toLocalInput(task?.dueAt, region.timezone)} />
      <Select label="Prioridad" name="priority" defaultValue={task?.priority ?? "normal"}>
        {options(PRIORITY_LABELS)}
      </Select>
      <OwnerSelect name="assigneeId" label="Asignada a" value={task ? task.assigneeId : undefined} />
      <EntityPicker label="Contacto" name="contactId" type="contactos" initial={contactRef} />
      <EntityPicker label="Negocio" name="dealId" type="negocios" initial={dealRef} />
      <Textarea label="Detalles" name="description" defaultValue={task?.description ?? ""} className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <FormActions>{task ? "Guardar" : "Crear tarea"}</FormActions>
      </div>
    </ActionForm>
  );
}

export function ProductForm({ product }: { product?: Product }) {
  const { region } = useApp();
  return (
    <ActionForm action={saveProduct} className="grid gap-4 sm:grid-cols-2">
      {product && <input type="hidden" name="id" value={product.id} />}
      <Input label="Nombre" name="name" defaultValue={product?.name} required className="sm:col-span-2" autoFocus={!product} />
      <Input
        label={`Precio sin impuesto (${region.currency})`}
        name="price"
        type="number"
        min={0}
        step="any"
        inputMode="decimal"
        defaultValue={product?.price ?? ""}
        required
      />
      <Input label="Unidad" name="unit" placeholder="pieza, hora, kg…" defaultValue={product?.unit ?? ""} />
      <Input label="Código" name="sku" defaultValue={product?.sku ?? ""} />
      <Textarea label="Descripción" name="description" defaultValue={product?.description ?? ""} className="sm:col-span-2" />
      <Checkbox name="active" label="Disponible para cotizar" defaultChecked={product?.active ?? true} className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <FormActions>{product ? "Guardar" : "Crear producto"}</FormActions>
      </div>
    </ActionForm>
  );
}
