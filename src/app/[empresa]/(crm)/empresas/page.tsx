import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "@/components/link";
import { FilterSearch } from "@/components/filters";
import { DialogButton } from "@/components/form";
import { CompanyForm } from "@/components/forms-crm";
import { Card, EmptyState, LinkButton, PageHeader, Pagination } from "@/components/ui";
import { money } from "@/lib/format";
import { pageHref, pageParam, type SearchParams } from "@/lib/params";
import { requireUser } from "@/server/auth";
import { listCompanies, PAGE_SIZE } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Empresas" };

export default async function CompaniesPage({ searchParams }: { searchParams: SearchParams }) {
  await requireUser();
  const params = await searchParams;
  const page = pageParam(params.pagina);
  const [{ rows, total }, settings] = await Promise.all([listCompanies(params.q, page), getSettings()]);
  const create = (
    <DialogButton variant="primary" title="Nueva empresa" label={<><Plus size={16} aria-hidden /> Nueva empresa</>}>
      <CompanyForm />
    </DialogButton>
  );
  return (
    <>
      <PageHeader title="Empresas" description={`${total} ${total === 1 ? "empresa" : "empresas"}`}>
        {create}
      </PageHeader>
      <div className="mb-3 flex max-w-md">
        <FilterSearch placeholder="Nombre, ciudad o sector" />
      </div>
      <Card flush>
        {rows.length === 0 ? (
          <EmptyState
            title={params.q ? "Ninguna empresa coincide" : "Todavía no tienes empresas"}
            action={params.q ? <LinkButton href="/empresas">Quitar búsqueda</LinkButton> : create}
          >
            {!params.q && "Agrupa aquí a los contactos que trabajan en el mismo lugar y mira cuánto les has vendido."}
          </EmptyState>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-list">
              <thead>
                <tr>
                  <th>Empresa</th>
                  <th className="hidden md:table-cell">Ciudad</th>
                  <th className="text-right">Contactos</th>
                  <th className="hidden text-right sm:table-cell">En negociación</th>
                  <th className="hidden text-right sm:table-cell">Vendido</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="relative">
                    <td>
                      <Link href={`/empresas/${c.id}`} className="font-semibold after:absolute after:inset-0">
                        {c.name}
                      </Link>
                      {c.industry && <div className="text-[13px] text-muted">{c.industry}</div>}
                    </td>
                    <td className="hidden md:table-cell">{c.city}</td>
                    <td className="num text-right">{c.contacts}</td>
                    <td className="num hidden text-right sm:table-cell">{money(c.openAmount, settings)}</td>
                    <td className="num hidden text-right sm:table-cell">{money(c.wonAmount, settings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} pages={Math.ceil(total / PAGE_SIZE)} href={pageHref("/empresas", params)} />
      </Card>
    </>
  );
}
