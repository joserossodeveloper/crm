import type { Settings } from "@/db/schema";
import { formatDay, money, number } from "@/lib/format";
import { lineNet } from "@/lib/quotes";
import { formatPhone } from "@/lib/phone";
import type { FullQuote } from "@/server/queries/crm";

/** La cotización tal como la ve el cliente, en pantalla o impresa. */
export function QuoteSheet({ quote, settings }: { quote: FullQuote; settings: Settings }) {
  const show = (n: number) => money(n, { ...settings, currency: quote.currency });
  const hasDiscount = quote.items.some((i) => i.discountPct > 0);
  return (
    <article className="card p-5 sm:p-8 print:border-0 print:p-0">
      <header className="flex flex-wrap justify-between gap-6 border-b border-line pb-6">
        <div>
          <p className="text-lg font-bold">{settings.companyName}</p>
          <address className="mt-1 text-muted not-italic">
            {[settings.companyTaxId, settings.companyAddress, settings.companyPhone, settings.companyEmail].filter(Boolean).map((line) => (
              <div key={line}>{line}</div>
            ))}
          </address>
        </div>
        <dl className="num grid grid-cols-[auto_auto] content-start gap-x-4 gap-y-1">
          <dt className="text-muted">Cotización</dt>
          <dd className="text-right font-bold">{quote.number}</dd>
          <dt className="text-muted">Fecha</dt>
          <dd className="text-right">{formatDay(quote.issueDate)}</dd>
          {quote.validUntil && (
            <>
              <dt className="text-muted">Válida hasta</dt>
              <dd className="text-right">{formatDay(quote.validUntil)}</dd>
            </>
          )}
        </dl>
      </header>
      {(quote.contact || quote.company) && (
        <div className="py-5">
          <p className="text-muted">Para</p>
          <p className="font-semibold">{quote.contact?.name ?? quote.company?.name}</p>
          {quote.contact && quote.company && <p>{quote.company.name}</p>}
          {quote.company?.taxId && <p className="text-muted">{quote.company.taxId}</p>}
          {quote.contact?.phone && <p className="num text-muted">{formatPhone(quote.contact.phone)}</p>}
        </div>
      )}
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-ink text-xs font-semibold text-muted">
              <th className="py-2 pr-3">Descripción</th>
              <th className="px-3 py-2 text-right">Cant.</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell print:table-cell">Precio</th>
              {hasDiscount && <th className="px-3 py-2 text-right">Desc.</th>}
              <th className="py-2 pl-3 text-right">Importe</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((i) => (
              <tr key={i.id} className="border-b border-line align-top">
                <td className="py-3 pr-3 whitespace-pre-wrap">
                  {i.description}
                  <span className="num block text-[13px] text-muted sm:hidden print:hidden">{show(i.unitPrice)} c/u</span>
                </td>
                <td className="num px-3 py-3 text-right">{number(i.quantity, settings.country)}</td>
                <td className="num hidden px-3 py-3 text-right whitespace-nowrap sm:table-cell print:table-cell">{show(i.unitPrice)}</td>
                {hasDiscount && <td className="num px-3 py-3 text-right">{i.discountPct ? `${i.discountPct} %` : ""}</td>}
                <td className="num py-3 pl-3 text-right whitespace-nowrap">{show(lineNet(i))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="num mt-5 ml-auto grid w-full max-w-64 grid-cols-[1fr_auto] gap-y-1.5 text-right [&_dt]:pr-6">
        <dt className="text-left text-muted">Subtotal</dt>
        <dd>{show(quote.subtotal)}</dd>
        {quote.discount > 0 && (
          <>
            <dt className="text-left text-muted">Descuento</dt>
            <dd>−{show(quote.discount)}</dd>
          </>
        )}
        {quote.tax > 0 && (
          <>
            <dt className="text-left text-muted">{quote.taxName}</dt>
            <dd>{show(quote.tax)}</dd>
          </>
        )}
        <dt className="border-t border-ink pt-2 text-left text-base font-bold">Total</dt>
        <dd className="border-t border-ink pt-2 text-base font-bold">{show(quote.total)}</dd>
      </dl>
      {(quote.notes || quote.terms) && (
        <div className="mt-8 grid gap-4 border-t border-line pt-5 text-soft">
          {quote.notes && <p className="whitespace-pre-wrap">{quote.notes}</p>}
          {quote.terms && (
            <div>
              <p className="font-semibold text-ink">Condiciones</p>
              <p className="whitespace-pre-wrap">{quote.terms}</p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
