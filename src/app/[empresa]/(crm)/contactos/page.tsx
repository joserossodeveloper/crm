import { Download, Plus, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link, { DownloadLink } from "@/components/link";
import { ContactStage } from "@/components/badges";
import { FilterSearch, FilterSelect } from "@/components/filters";
import { DialogButton } from "@/components/form";
import { ContactForm } from "@/components/forms-crm";
import { Avatar, Button, Card, cx, EmptyState, LinkButton, PageHeader, Pagination, TagChip } from "@/components/ui";
import { shortWhen } from "@/lib/format";
import { CONTACT_STAGE_LABELS } from "@/lib/labels";
import { formatPhone } from "@/lib/phone";
import { pageParam, pageHref, type SearchParams } from "@/lib/params";
import { requireUser } from "@/server/auth";
import { getTags, getTeam, listContacts, PAGE_SIZE } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Contactos" };

export default async function ContactsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const page = pageParam(params.pagina);
  const [{ rows, total }, tags, team, settings] = await Promise.all([listContacts(params, page), getTags(), getTeam(), getSettings()]);
  const filtered = !!(params.q || params.etapa || params.etiqueta || params.responsable);
  const query = new URLSearchParams(Object.entries(params).filter(([k, v]) => v && k !== "pagina") as [string, string][]);

  const create = (
    <DialogButton
      variant="primary"
      title="Nuevo contacto"
      label={
        <>
          <Plus size={16} aria-hidden /> Nuevo contacto
        </>
      }
    >
      <ContactForm tags={tags} />
    </DialogButton>
  );

  return (
    <>
      <PageHeader title="Contactos" description={`${total} ${total === 1 ? "contacto" : "contactos"}${filtered ? " con estos filtros" : ""}`}>
        <LinkButton href="/contactos/importar">
          <Upload size={16} aria-hidden /> Importar
        </LinkButton>
        {user.role === "admin" && total > 0 && (
          <DownloadLink href={`/api/contactos/exportar?${query}`}>
            <Button tabIndex={-1}>
              <Download size={16} aria-hidden /> Exportar
            </Button>
          </DownloadLink>
        )}
        {create}
      </PageHeader>

      <div className="mb-3 flex flex-wrap gap-2">
        <FilterSearch placeholder="Nombre, teléfono, correo o empresa" />
        <FilterSelect name="etapa" label="Etapa" options={Object.entries(CONTACT_STAGE_LABELS)} />
        {tags.length > 0 && <FilterSelect name="etiqueta" label="Etiqueta" options={tags.map((t) => [t.id, t.name])} />}
        <FilterSelect name="responsable" label="Responsable" options={[...team.map((u): [string, string] => [u.id, u.name]), ["nadie", "Sin asignar"]]} />
        <FilterSelect name="orden" label="Más recientes" options={[["nombre", "Por nombre"], ["nuevos", "Últimos creados"]]} />
      </div>

      <Card flush>
        {rows.length === 0 ? (
          <EmptyState
            title={filtered ? "Ningún contacto coincide" : "Todavía no tienes contactos"}
            action={filtered ? <LinkButton href="/contactos">Quitar filtros</LinkButton> : create}
          >
            {filtered
              ? "Prueba con menos filtros o revisa cómo está escrito el nombre."
              : "Crea el primero, importa tu lista de Excel o espera a que alguien te escriba por WhatsApp: se agregan solos."}
          </EmptyState>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-list">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Etapa</th>
                  <th className="hidden md:table-cell">Empresa</th>
                  <th className="hidden lg:table-cell">Etiquetas</th>
                  <th className="hidden md:table-cell">Responsable</th>
                  <th className="hidden text-right sm:table-cell">Último contacto</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="relative">
                    <td>
                      <div className="flex items-center gap-3">
                        <Avatar name={c.name} />
                        <div className="min-w-0">
                          <Link href={`/contactos/${c.id}`} className="font-semibold after:absolute after:inset-0">
                            {c.name}
                          </Link>
                          <div className="num text-[13px] text-muted">
                            {c.phone ? formatPhone(c.phone) : c.username ? `@${c.username}` : (c.email ?? "Sin teléfono")}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <ContactStage stage={c.stage} />
                    </td>
                    <td className="hidden md:table-cell">{c.company ?? <Dash />}</td>
                    <td className="hidden lg:table-cell">
                      {c.tags.length ? (
                        <div className="flex flex-wrap gap-1">
                          {c.tags.map((t) => (
                            <TagChip key={t.id} name={t.name} color={t.color} />
                          ))}
                        </div>
                      ) : (
                        <Dash />
                      )}
                    </td>
                    <td className="hidden md:table-cell">{c.owner ?? <Dash />}</td>
                    <td className={cx("num hidden text-right whitespace-nowrap text-muted sm:table-cell")}>
                      {shortWhen(c.lastMessageAt ?? c.createdAt, settings.timezone)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} pages={Math.ceil(total / PAGE_SIZE)} href={pageHref("/contactos", params)} />
      </Card>
    </>
  );
}

const Dash = () => (
  <span className="text-muted" aria-label="Sin dato">
    –
  </span>
);
