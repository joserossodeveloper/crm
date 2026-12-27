import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "@/components/link";
import { QuoteStatus } from "@/components/badges";
import { FilterSearch, FilterSelect } from "@/components/filters";
import { Card, EmptyState, LinkButton, PageHeader, Pagination } from "@/components/ui";
import { formatDay, isoDay, money } from "@/lib/format";
import { QUOTE_STATUS_LABELS, quoteStatus } from "@/lib/labels";
import { pageHref, pageParam, type SearchParams } from "@/lib/params";
import { requireUser } from "@/server/auth";
import { listQuotes, PAGE_SIZE } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Cotizaciones" };

export default async function QuotesPage({ searchParams }: { searchParams: SearchParams }) {
  await requireUser();
  const params = await searchParams;
  const settings = await getSettings();
  const today = isoDay(new Date(), settings.timezone);
  const page = pageParam(params.pagina);
  const { rows, total } = await listQuotes(params, today, page);
  const filtered = !!(params.q || params.estado);
  const create = (
    <LinkButton href="/cotizaciones/nueva" variant="primary">
      <Plus size={16} aria-hidden /> Nueva cotización
    </LinkButton>
  );
  return (
    <>
      <PageHeader title="Cotizaciones">{create}</PageHeader>
      <div className="mb-3 flex max-w-xl flex-wrap gap-2">
        <FilterSearch placeholder="Número, contacto o empresa" />
        <FilterSelect name="estado" label="Estado" options={Object.entries(QUOTE_STATUS_LABELS)} />
      </div>
      <Card flush>
        {rows.length === 0 ? (
          <EmptyState
            title={filtered ? "Ninguna cotización coincide" : "Todavía no hay cotizaciones"}
            action={filtered ? <LinkButton href="/cotizaciones">Quitar filtros</LinkButton> : create}
          >
            {!filtered && "Arma una con tu catálogo y envíala por WhatsApp. El cliente la acepta desde su teléfono."}
          </EmptyState>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-list">
              <thead>
                <tr>
                  <th>Número</th>
                  <th>Cliente</th>
                  <th className="hidden sm:table-cell">Estado</th>
                  <th className="hidden md:table-cell">Fecha</th>
                  <th className="hidden md:table-cell">Vigencia</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((q) => (
                  <tr key={q.id} className="relative">
                    <td className="num whitespace-nowrap">
                      <Link href={`/cotizaciones/${q.id}`} className="font-semibold after:absolute after:inset-0">
                        {q.number}
                      </Link>
                      <div className="mt-1 sm:hidden">
                        <QuoteStatus status={quoteStatus(q, today)} />
                      </div>
                    </td>
                    <td>
                      {q.contact ?? q.company ?? "Sin cliente"}
                      {q.contact && q.company && <div className="text-[13px] text-muted">{q.company}</div>}
                    </td>
                    <td className="hidden sm:table-cell">
                      <QuoteStatus status={quoteStatus(q, today)} />
                    </td>
                    <td className="num hidden whitespace-nowrap md:table-cell">{formatDay(q.issueDate)}</td>
                    <td className="num hidden whitespace-nowrap md:table-cell">{formatDay(q.validUntil)}</td>
                    <td className="num text-right font-semibold whitespace-nowrap">{money(q.total, { ...settings, currency: q.currency })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} pages={Math.ceil(total / PAGE_SIZE)} href={pageHref("/cotizaciones", params)} />
      </Card>
    </>
  );
}
