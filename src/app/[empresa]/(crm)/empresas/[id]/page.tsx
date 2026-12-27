import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { ContactStage } from "@/components/badges";
import { ConfirmButton, DialogButton } from "@/components/form";
import { CompanyForm, DealForm } from "@/components/forms-crm";
import { DealLines, QuoteLines } from "@/components/record-lists";
import { Timeline } from "@/components/timeline";
import { Avatar, Card, DataList, PageHeader } from "@/components/ui";
import { isoDay } from "@/lib/format";
import { deleteCompany } from "@/server/actions/contacts";
import { requireUser } from "@/server/auth";
import { getCompany, getStages } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export async function generateMetadata({ params }: PageProps<"/[empresa]/empresas/[id]">): Promise<Metadata> {
  await requireUser();
  return { title: (await getCompany((await params).id))?.name ?? "Empresa" };
}

const siteUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);

export default async function CompanyPage({ params }: PageProps<"/[empresa]/empresas/[id]">) {
  const user = await requireUser();
  const company = await getCompany((await params).id);
  if (!company) notFound();
  const [stages, settings] = await Promise.all([getStages(), getSettings()]);
  return (
    <>
      <PageHeader back={{ href: "/empresas", label: "Empresas" }} title={company.name} description={company.industry}>
        {user.role === "admin" && (
          <ConfirmButton
            variant="danger"
            label={<><Trash2 size={15} aria-hidden /> Eliminar</>}
            title="Eliminar empresa"
            description={
              <>
                Se borrarán <strong>{company.name}</strong> y su historial. Sus contactos y negocios se conservan sin empresa.
              </>
            }
            confirm="Eliminar empresa"
            action={deleteCompany.bind(null, { id: company.id })}
          />
        )}
        <DialogButton variant="primary" title="Editar empresa" label={<><Pencil size={15} aria-hidden /> Editar</>}>
          <CompanyForm company={company} />
        </DialogButton>
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <div className="grid gap-4">
          <Card title="Datos">
            <DataList
              items={[
                ["Id. fiscal", company.taxId],
                ["Teléfono", company.phone],
                ["Correo", company.email && <a className="hover:underline" href={`mailto:${company.email}`}>{company.email}</a>],
                ["Sitio web", company.website && <a className="text-brand hover:underline" href={siteUrl(company.website)} target="_blank" rel="noreferrer">{company.website}</a>],
                ["Dirección", company.address],
                ["Ciudad", company.city],
                ["Responsable", company.owner?.name ?? "Sin asignar"],
                ["Notas", company.notes && <span className="whitespace-pre-wrap">{company.notes}</span>],
              ]}
            />
          </Card>
          <Card title="Contactos" flush>
            {company.contacts.length === 0 ? (
              <p className="px-4 py-4 text-muted">Asigna esta empresa desde la ficha de un contacto.</p>
            ) : (
              <ul className="divide-y divide-line">
                {company.contacts.map((c) => (
                  <li key={c.id} className="relative flex items-center gap-3 px-4 py-3 hover:bg-sunken">
                    <Avatar name={c.name} size={32} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/contactos/${c.id}`} className="font-medium after:absolute after:inset-0">
                        {c.name}
                      </Link>
                      {c.position && <div className="text-[13px] text-muted">{c.position}</div>}
                    </div>
                    <ContactStage stage={c.stage} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card
            title="Negocios"
            flush
            action={
              <DialogButton size="sm" variant="ghost" title="Nuevo negocio" label={<><Plus size={15} aria-hidden /> Negocio</>}>
                <DealForm stages={stages} company={{ id: company.id, label: company.name }} />
              </DialogButton>
            }
          >
            <DealLines deals={company.deals} region={settings} />
          </Card>
          <Card title="Cotizaciones" flush>
            <QuoteLines quotes={company.quotes} region={settings} today={isoDay(new Date(), settings.timezone)} />
          </Card>
        </div>
        <Timeline entries={company.history} target={{ companyId: company.id }} />
      </div>
    </>
  );
}
