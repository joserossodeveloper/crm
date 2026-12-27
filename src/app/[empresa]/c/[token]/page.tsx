import { and, eq, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PrintButton, QuoteResponse } from "@/components/quote-actions";
import { QuoteSheet } from "@/components/quote-sheet";
import { Notice } from "@/components/ui";
import { db } from "@/db";
import { quotes } from "@/db/schema";
import { isoDay } from "@/lib/format";
import { quoteStatus } from "@/lib/labels";
import { currentUser } from "@/server/auth";
import { getQuoteByToken } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";
import { requestTenant, scoped } from "@/server/tenants";

export const dynamic = "force-dynamic";

const load = cache(async (token: string) => {
  // Si la empresa está suspendida, sus enlaces tampoco funcionan.
  const active = (await requestTenant())?.status === "activa";
  const quote = active && token.length >= 20 ? await getQuoteByToken(token) : null;
  // Un borrador no es visible para el cliente aunque tenga el enlace.
  return quote && quote.status !== "borrador" ? quote : null;
});

const markViewed = scoped(async (id: string) => {
  await db.update(quotes).set({ viewedAt: new Date() }).where(and(eq(quotes.id, id), isNull(quotes.viewedAt)));
});

export async function generateMetadata({ params }: PageProps<"/[empresa]/c/[token]">): Promise<Metadata> {
  const [quote, settings] = await Promise.all([load((await params).token), getSettings()]);
  return { title: { absolute: quote ? `Cotización ${quote.number} · ${settings.companyName}` : "Cotización" } };
}

export default async function PublicQuotePage({ params }: PageProps<"/[empresa]/c/[token]">) {
  const { token } = await params;
  const [quote, settings, viewer] = await Promise.all([load(token), getSettings(), currentUser()]);
  if (!quote) notFound();
  // WhatsApp visita el enlace para armar la vista previa: eso no cuenta como que el cliente lo abrió.
  const robot = /bot|crawl|spider|preview|facebookexternalhit|whatsapp/i.test((await headers()).get("user-agent") ?? "");
  if (!viewer && !robot && !quote.viewedAt) {
    await markViewed(quote.id);
  }
  const status = quoteStatus(quote, isoDay(new Date(), settings.timezone));
  return (
    <main className="mx-auto max-w-3xl px-3 py-6 sm:px-6 sm:py-10 print:max-w-none print:p-0">
      <div className="no-print mb-3 grid gap-3">
        {status === "aceptada" && <Notice tone="brand">Aceptaste esta cotización. Te contactaremos para coordinar los siguientes pasos.</Notice>}
        {status === "rechazada" && <Notice tone="warn">Rechazaste esta cotización. Si cambias de opinión, escríbenos.</Notice>}
        {status === "vencida" && <Notice tone="warn">Esta cotización ya venció. Escríbenos y te preparamos una actualizada.</Notice>}
        <div className="flex justify-end">
          <PrintButton />
        </div>
      </div>
      <QuoteSheet quote={quote} settings={settings} />
      {status === "enviada" && <QuoteResponse token={token} />}
    </main>
  );
}
