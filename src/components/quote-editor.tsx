"use client";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Product } from "@/db/schema";
import { money } from "@/lib/format";
import { lineNet, quoteTotals } from "@/lib/quotes";
import { saveQuote } from "@/server/actions/sales";
import { useApp } from "./context";
import { useAction } from "./form";
import { EntityPicker } from "./picker";
import { Button, Card, IconButton } from "./ui";

type Ref = { id: string; label: string } | null;
type Line = { key: number; productId: string | null; description: string; quantity: string; unitPrice: string; discountPct: string; taxRate: string };
export type QuoteDraft = {
  id?: string;
  contact: Ref;
  company: Ref;
  deal: Ref;
  issueDate: string;
  validUntil: string;
  notes: string;
  terms: string;
  currency: string;
  taxName: string;
  defaultTax: number;
  lines: Omit<Line, "key">[];
};

const num = (v: string) => Number(v.replace(",", ".")) || 0;
let nextKey = 1;

export function QuoteEditor({ draft, products }: { draft: QuoteDraft; products: Product[] }) {
  const { region } = useApp();
  const router = useRouter();
  const { run, pending } = useAction();
  const blank = (): Line => ({ key: nextKey++, productId: null, description: "", quantity: "1", unitPrice: "", discountPct: "", taxRate: String(draft.defaultTax || "") });
  const [lines, setLines] = useState<Line[]>(() => (draft.lines.length ? draft.lines.map((l, i) => ({ ...l, key: -i - 1 })) : [{ ...blank(), key: 0 }]));
  const [contact, setContact] = useState(draft.contact);
  const [company, setCompany] = useState(draft.company);
  const [deal, setDeal] = useState(draft.deal);
  const [issueDate, setIssueDate] = useState(draft.issueDate);
  const [validUntil, setValidUntil] = useState(draft.validUntil);
  const [notes, setNotes] = useState(draft.notes);
  const [terms, setTerms] = useState(draft.terms);
  const [error, setError] = useState<string | null>(null);

  const parsed = lines.map((l) => ({
    productId: l.productId,
    description: l.description,
    quantity: num(l.quantity),
    unitPrice: num(l.unitPrice),
    discountPct: num(l.discountPct),
    taxRate: num(l.taxRate),
  }));
  const totals = quoteTotals(parsed);
  const show = (n: number) => money(n, { ...region, currency: draft.currency });
  const edit = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const describe = (key: number, description: string) => {
    // Al elegir un producto del catálogo se completa su precio.
    const product = products.find((p) => p.name === description);
    edit(key, product ? { description, productId: product.id, unitPrice: String(product.price) } : { description, productId: null });
  };

  const save = () =>
    run(
      () =>
        saveQuote({
          id: draft.id,
          contactId: contact?.id,
          companyId: company?.id,
          dealId: deal?.id,
          issueDate,
          validUntil,
          notes,
          terms,
          items: parsed.filter((l) => l.description.trim() || l.unitPrice),
        }),
      (r) => setError(r.ok ? null : r.error),
    );

  return (
    <div className="grid gap-4">
      <Card title="Cliente">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <EntityPicker label="Contacto" name="contactId" type="contactos" initial={draft.contact} onChange={setContact} hint="Necesario para enviarla por WhatsApp." />
          <EntityPicker label="Empresa" name="companyId" type="empresas" initial={draft.company} onChange={setCompany} />
          <EntityPicker label="Negocio" name="dealId" type="negocios" initial={draft.deal} onChange={setDeal} />
          <label>
            <span className="mb-1 block font-medium">Fecha</span>
            <input type="date" className="control" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
          </label>
          <label>
            <span className="mb-1 block font-medium">Válida hasta</span>
            <input type="date" className="control" value={validUntil} min={issueDate} onChange={(e) => setValidUntil(e.target.value)} />
          </label>
        </div>
      </Card>

      <Card title="Productos y servicios">
        <datalist id="catalogo">
          {products.map((p) => (
            <option key={p.id} value={p.name}>
              {show(p.price)}
            </option>
          ))}
        </datalist>
        <div className="hidden gap-3 pb-2 text-xs font-semibold text-muted lg:grid lg:grid-cols-[minmax(0,1fr)_5rem_8rem_5rem_5rem_8rem_2.25rem]">
          <span>Descripción</span>
          <span className="text-right">Cantidad</span>
          <span className="text-right">Precio</span>
          <span className="text-right">Desc. %</span>
          <span className="text-right">{draft.taxName} %</span>
          <span className="text-right">Importe</span>
        </div>
        <ul className="space-y-3">
          {lines.map((l, i) => {
            const field = (key: "quantity" | "unitPrice" | "discountPct" | "taxRate", label: string) => (
              <label>
                <span className="mb-1 block text-xs font-semibold text-muted lg:sr-only">{label}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className="control num text-right"
                  value={l[key]}
                  placeholder="0"
                  onChange={(e) => /^[\d.,]*$/.test(e.target.value) && edit(l.key, { [key]: e.target.value })}
                />
              </label>
            );
            return (
              <li
                key={l.key}
                className="grid grid-cols-2 items-end gap-3 border-b border-line pb-3 last:border-0 last:pb-0 sm:grid-cols-4 lg:grid-cols-[minmax(0,1fr)_5rem_8rem_5rem_5rem_8rem_2.25rem] lg:border-0 lg:pb-0"
              >
                <label className="col-span-full lg:col-span-1">
                  <span className="mb-1 block text-xs font-semibold text-muted lg:sr-only">Descripción</span>
                  <input
                    list="catalogo"
                    className="control"
                    placeholder="Elige del catálogo o escribe"
                    value={l.description}
                    onChange={(e) => describe(l.key, e.target.value)}
                  />
                </label>
                {field("quantity", "Cantidad")}
                {field("unitPrice", "Precio")}
                {field("discountPct", "Descuento %")}
                {field("taxRate", `${draft.taxName} %`)}
                <span className="num self-center text-right font-semibold max-lg:text-left">{show(lineNet(parsed[i]!))}</span>
                <IconButton
                  label={`Quitar renglón ${i + 1}`}
                  className="max-lg:justify-self-end"
                  onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blank()]))}
                >
                  <Trash2 size={16} />
                </IconButton>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <Button onClick={() => setLines((ls) => [...ls, blank()])}>
            <Plus size={16} aria-hidden /> Agregar renglón
          </Button>
          <dl className="num grid min-w-56 grid-cols-[1fr_auto] gap-y-1.5 text-right [&_dt]:pr-8">
            <dt className="text-left text-muted">Subtotal</dt>
            <dd>{show(totals.subtotal)}</dd>
            {totals.discount > 0 && (
              <>
                <dt className="text-left text-muted">Descuento</dt>
                <dd>−{show(totals.discount)}</dd>
              </>
            )}
            <dt className="text-left text-muted">{draft.taxName}</dt>
            <dd>{show(totals.tax)}</dd>
            <dt className="border-t border-line pt-2 text-left text-base font-bold">Total</dt>
            <dd className="border-t border-line pt-2 text-base font-bold">{show(totals.total)}</dd>
          </dl>
        </div>
      </Card>

      <Card title="Notas y condiciones">
        <div className="grid gap-4 md:grid-cols-2">
          <label>
            <span className="mb-1 block font-medium">Notas para el cliente</span>
            <textarea className="control" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <label>
            <span className="mb-1 block font-medium">Condiciones</span>
            <textarea className="control" rows={4} value={terms} onChange={(e) => setTerms(e.target.value)} />
          </label>
        </div>
      </Card>

      {error && (
        <p role="alert" className="rounded-md bg-danger-soft px-3.5 py-2.5 font-medium text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={() => router.back()}>Cancelar</Button>
        <Button variant="primary" disabled={pending} onClick={save}>
          {pending ? "Guardando…" : "Guardar cotización"}
        </Button>
      </div>
    </div>
  );
}
