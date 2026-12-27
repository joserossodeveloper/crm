import type { Metadata } from "next";
import { QuoteEditor } from "@/components/quote-editor";
import { PageHeader } from "@/components/ui";
import { addDays, isoDay } from "@/lib/format";
import type { SearchParams } from "@/lib/params";
import { requireUser } from "@/server/auth";
import { getContact, getDeal, listProducts } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Nueva cotización" };

export default async function NewQuotePage({ searchParams }: { searchParams: SearchParams }) {
  await requireUser();
  const { contacto, negocio } = await searchParams;
  const [contact, deal, products, s] = await Promise.all([
    contacto ? getContact(contacto) : null,
    negocio ? getDeal(negocio) : null,
    listProducts(),
    getSettings(),
  ]);
  const today = isoDay(new Date(), s.timezone);
  const company = contact?.company ?? deal?.company;
  return (
    <>
      <PageHeader back={{ href: "/cotizaciones", label: "Cotizaciones" }} title="Nueva cotización" />
      <QuoteEditor
        products={products.filter((p) => p.active)}
        draft={{
          contact: contact ? { id: contact.id, label: contact.name } : null,
          company: company ? { id: company.id, label: company.name } : null,
          deal: deal ? { id: deal.id, label: deal.title } : null,
          issueDate: today,
          validUntil: addDays(today, 15),
          notes: "",
          terms: s.quoteTerms ?? "",
          currency: s.currency,
          taxName: s.taxName,
          defaultTax: s.taxRate,
          lines: [],
        }}
      />
    </>
  );
}
