import Link from "@/components/link";
import { formatDay, money, type Region } from "@/lib/format";
import { quoteStatus } from "@/lib/labels";
import type { Quote } from "@/db/schema";
import { DealStage, QuoteStatus } from "./badges";

type DealLine = {
  id: string;
  title: string;
  amount: number;
  stage: string;
  kind: "abierta" | "ganada" | "perdida";
  expectedClose: string | null;
};

export function DealLines({ deals, region }: { deals: DealLine[]; region: Region }) {
  if (!deals.length) return <p className="px-4 py-4 text-muted">Sin negocios.</p>;
  return (
    <ul className="divide-y divide-line">
      {deals.map((d) => (
        <li key={d.id} className="relative flex items-center justify-between gap-3 px-4 py-3 hover:bg-sunken">
          <div className="min-w-0">
            <Link href={`/negocios/${d.id}`} className="font-medium after:absolute after:inset-0">
              {d.title}
            </Link>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <DealStage name={d.stage} kind={d.kind} />
              {d.kind === "abierta" && d.expectedClose && <span>Cierre {formatDay(d.expectedClose)}</span>}
            </div>
          </div>
          <span className="num font-semibold">{money(d.amount, region)}</span>
        </li>
      ))}
    </ul>
  );
}

export function QuoteLines({ quotes, region, today }: { quotes: Quote[]; region: Region; today: string }) {
  if (!quotes.length) return <p className="px-4 py-4 text-muted">Sin cotizaciones.</p>;
  return (
    <ul className="divide-y divide-line">
      {quotes.map((q) => (
        <li key={q.id} className="relative flex items-center justify-between gap-3 px-4 py-3 hover:bg-sunken">
          <div>
            <Link href={`/cotizaciones/${q.id}`} className="font-medium after:absolute after:inset-0">
              {q.number}
            </Link>
            <div className="mt-1 flex items-center gap-2 text-[13px] text-muted">
              <QuoteStatus status={quoteStatus(q, today)} /> {formatDay(q.issueDate)}
            </div>
          </div>
          <span className="num font-semibold">{money(q.total, { ...region, currency: q.currency })}</span>
        </li>
      ))}
    </ul>
  );
}
