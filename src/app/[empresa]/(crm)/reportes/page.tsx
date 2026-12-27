import type { Metadata } from "next";
import Link from "@/components/link";
import { BarList, ColumnChart } from "@/components/charts";
import { Card, cx, EmptyState, PageHeader } from "@/components/ui";
import { formatDay, money, number, percent } from "@/lib/format";
import type { SearchParams } from "@/lib/params";
import { requireUser } from "@/server/auth";
import { type RangeKey, RANGES, report } from "@/server/queries/reports";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Reportes" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
function duration(minutes: number) {
  if (minutes < 1) return "menos de 1 min";
  if (minutes < 90) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  return hours < 48 ? `${number(Math.round(hours * 10) / 10)} h` : `${number(Math.round((hours / 24) * 10) / 10)} días`;
}

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireUser();
  const { rango } = await searchParams;
  const range: RangeKey = rango && rango in RANGES ? (rango as RangeKey) : "30";
  const settings = await getSettings();
  const r = await report(range, settings.timezone);
  const cash = (n: number) => money(n, settings);
  const periodName = { dia: "día", semana: "semana", mes: "mes" }[RANGES[range].unit];
  const messages = r.chat.reduce((n, c) => n + c.in + c.out, 0);

  return (
    <>
      <PageHeader title="Reportes" description={`Desde el ${formatDay(r.from)} hasta hoy.`} />
      <nav aria-label="Periodo" className="mb-4 flex flex-wrap gap-1">
        {(Object.keys(RANGES) as RangeKey[]).map((key) => (
          <Link
            key={key}
            href={`/reportes?rango=${key}`}
            aria-current={key === range ? "page" : undefined}
            className={cx("rounded-md px-3 py-1.5 font-medium", key === range ? "bg-brand-soft text-brand-strong" : "text-muted hover:text-ink")}
          >
            {RANGES[key].label}
          </Link>
        ))}
      </nav>

      <dl className="card mb-4 grid grid-cols-2 gap-x-6 gap-y-4 p-4 sm:grid-cols-3 lg:grid-cols-6">
        {(
          [
            ["Vendido", money(r.revenue, settings, true)],
            ["Negocios ganados", number(r.wonCount, settings.country)],
            ["Tasa de cierre", r.closeRate === null ? "–" : percent(r.closeRate)],
            ["Venta promedio", r.averageSale === null ? "–" : money(Math.round(r.averageSale), settings, true)],
            ["Contactos nuevos", number(r.newContacts, settings.country)],
            ["Tiempo de respuesta", r.responseMinutes === null ? "–" : duration(r.responseMinutes)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-soft">{label}</dt>
            <dd className="mt-0.5 text-xl font-bold tracking-tight">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Ventas por ${periodName}`}>
          {r.wonCount ? (
            <ColumnChart
              title={`Ventas por ${periodName}`}
              format="dinero"
              series={[{ name: "Ventas", color: "marca" }]}
              points={r.sales.map((s) => ({ key: s.key, label: s.label, tick: s.tick, values: [s.amount], note: plural(s.n, "venta", "ventas") }))}
            />
          ) : (
            <EmptyState title="Sin ventas en este periodo">Se cuentan los negocios que pasaron a la etapa ganada.</EmptyState>
          )}
        </Card>
        <Card title={`Mensajes de WhatsApp por ${periodName}`}>
          {messages ? (
            <ColumnChart
              title={`Mensajes de WhatsApp por ${periodName}`}
              format="cantidad"
              series={[
                { name: "Recibidos", color: "marca" },
                { name: "Enviados", color: "naranja" },
              ]}
              points={r.chat.map((c) => ({ key: c.key, label: c.label, tick: c.tick, values: [c.in, c.out] }))}
            />
          ) : (
            <EmptyState title="Sin mensajes en este periodo" />
          )}
        </Card>

        <Card title="Resultados por vendedor" flush className="lg:col-span-2">
          {r.team.length ? (
            <div className="scroll-thin overflow-x-auto">
              <table className="table-list">
                <thead>
                  <tr>
                    <th>Vendedor</th>
                    <th className="text-right">Vendido</th>
                    <th className="text-right">Ganados</th>
                    <th className="text-right">Perdidos</th>
                    <th className="text-right">Tasa de cierre</th>
                    <th className="text-right">Mensajes enviados</th>
                  </tr>
                </thead>
                <tbody>
                  {r.team.map((p) => (
                    <tr key={p.id ?? "nadie"}>
                      <td className="font-semibold">{p.name}</td>
                      <td className="num text-right font-semibold">{cash(p.amount)}</td>
                      <td className="num text-right">{p.won}</td>
                      <td className="num text-right">{p.lost}</td>
                      <td className="num text-right">{p.won + p.lost ? percent(p.won / (p.won + p.lost)) : "–"}</td>
                      <td className="num text-right">{number(p.messages, settings.country)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Sin resultados en este periodo" />
          )}
        </Card>

        <Card title="De dónde llegan los contactos">
          {r.sources.length ? (
            <BarList
              format="cantidad"
              bars={r.sources.map((s) => ({ key: s.name, label: s.name, value: s.contacts, note: s.amount ? `${cash(s.amount)} vendidos` : undefined }))}
            />
          ) : (
            <EmptyState title="Sin contactos nuevos en este periodo" />
          )}
        </Card>
        <Card title="Por qué se pierden negocios">
          {r.reasons.length ? (
            <BarList
              format="cantidad"
              bars={r.reasons.map((x) => ({ key: x.reason, label: x.reason, value: x.n, note: cash(x.amount) }))}
            />
          ) : (
            <EmptyState title="Ningún negocio perdido en este periodo" />
          )}
        </Card>
      </div>
      {r.responseMinutes !== null && (
        <p className="mt-4 max-w-[75ch] text-[13px] text-muted">
          Tiempo de respuesta: la mitad de los clientes esperó menos que esto por la respuesta de una persona. Se calcula con{" "}
          {plural(r.responseCount, "respuesta", "respuestas")} y no cuenta los mensajes automáticos.
        </p>
      )}
    </>
  );
}
