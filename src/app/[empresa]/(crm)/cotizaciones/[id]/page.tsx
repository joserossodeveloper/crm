import { Pencil, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { QuoteStatus } from "@/components/badges";
import { ConfirmButton } from "@/components/form";
import { PrintButton, QuoteActions } from "@/components/quote-actions";
import { QuoteSheet } from "@/components/quote-sheet";
import { LinkButton, PageHeader } from "@/components/ui";
import { formatDateTime, isoDay } from "@/lib/format";
import { quoteStatus } from "@/lib/labels";
import { deleteQuote } from "@/server/actions/sales";
import { requireUser } from "@/server/auth";
import { getQuote } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";
import { tenantUrl } from "@/server/url";

export async function generateMetadata({ params }: PageProps<"/[empresa]/cotizaciones/[id]">): Promise<Metadata> {
  await requireUser();
  return { title: (await getQuote((await params).id))?.number ?? "Cotización" };
}

export default async function QuotePage({ params }: PageProps<"/[empresa]/cotizaciones/[id]">) {
  const user = await requireUser();
  const [quote, settings, base] = await Promise.all([getQuote((await params).id), getSettings(), tenantUrl("/c/")]);
  if (!quote) notFound();
  const facts = [
    quote.viewedAt && `Vista por el cliente el ${formatDateTime(quote.viewedAt, settings.timezone)}`,
    quote.respondedAt && `Respondida el ${formatDateTime(quote.respondedAt, settings.timezone)}`,
    quote.owner && `Hecha por ${quote.owner.name}`,
  ].filter(Boolean);
  return (
    <div className="mx-auto max-w-4xl">
      <div className="no-print">
        <PageHeader
          back={{ href: "/cotizaciones", label: "Cotizaciones" }}
          title={
            <span className="flex items-center gap-3">
              {quote.number} <QuoteStatus status={quoteStatus(quote, isoDay(new Date(), settings.timezone))} />
            </span>
          }
          description={
            <>
              {facts.join(" · ")}
              {quote.deal && (
                <>
                  {facts.length > 0 && " · "}
                  <Link className="text-brand hover:underline" href={`/negocios/${quote.deal.id}`}>
                    {quote.deal.title}
                  </Link>
                </>
              )}
            </>
          }
        >
          <QuoteActions
            id={quote.id}
            status={quote.status}
            url={`${base}${quote.publicToken}`}
            canSend={!!quote.contact && quote.status !== "aceptada" && quote.status !== "rechazada"}
          />
        </PageHeader>
      </div>
      <QuoteSheet quote={quote} settings={settings} />
      <div className="no-print mt-4 flex flex-wrap justify-end gap-2">
        <PrintButton />
        {quote.status !== "aceptada" && (
          <LinkButton href={`/cotizaciones/${quote.id}/editar`}>
            <Pencil size={15} aria-hidden /> Editar
          </LinkButton>
        )}
        {user.role === "admin" && (
          <ConfirmButton
            variant="danger"
            label={<><Trash2 size={15} aria-hidden /> Eliminar</>}
            title="Eliminar cotización"
            description={<>Se borrará <strong>{quote.number}</strong> y el enlace que tenga el cliente dejará de funcionar.</>}
            confirm="Eliminar cotización"
            action={deleteQuote.bind(null, { id: quote.id })}
          />
        )}
      </div>
    </div>
  );
}
