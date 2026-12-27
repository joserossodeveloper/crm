import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QuoteEditor } from "@/components/quote-editor";
import { PageHeader } from "@/components/ui";
import { requireUser, tenantRedirect } from "@/server/auth";
import { getQuote, listProducts } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Editar cotización" };

export default async function EditQuotePage({ params }: PageProps<"/[empresa]/cotizaciones/[id]/editar">) {
  await requireUser();
  const [quote, products, s] = await Promise.all([getQuote((await params).id), listProducts(), getSettings()]);
  if (!quote) notFound();
  if (quote.status === "aceptada") await tenantRedirect(`/cotizaciones/${quote.id}`);
  return (
    <>
      <PageHeader back={{ href: `/cotizaciones/${quote.id}`, label: quote.number }} title={`Editar ${quote.number}`} />
      <QuoteEditor
        products={products.filter((p) => p.active)}
        draft={{
          id: quote.id,
          contact: quote.contact && { id: quote.contact.id, label: quote.contact.name },
          company: quote.company && { id: quote.company.id, label: quote.company.name },
          deal: quote.deal && { id: quote.deal.id, label: quote.deal.title },
          issueDate: quote.issueDate,
          validUntil: quote.validUntil ?? "",
          notes: quote.notes ?? "",
          terms: quote.terms ?? "",
          currency: quote.currency,
          taxName: quote.taxName,
          defaultTax: s.taxRate,
          lines: quote.items.map((i) => ({
            productId: i.productId,
            description: i.description,
            quantity: String(i.quantity),
            unitPrice: String(i.unitPrice),
            discountPct: i.discountPct ? String(i.discountPct) : "",
            taxRate: i.taxRate ? String(i.taxRate) : "",
          })),
        }}
      />
    </>
  );
}
