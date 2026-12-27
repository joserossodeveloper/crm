import type { Metadata } from "next";
import Link from "@/components/link";
import type { ReactNode } from "react";
import { BarList, ColumnChart } from "@/components/charts";
import { TaskList } from "@/components/tasks";
import { Avatar, Card, cx, EmptyState, LinkButton, Notice, PageHeader } from "@/components/ui";
import { addDays, isoDay, money, percent, startOfDay, timeAgo } from "@/lib/format";
import { ACTIVITY_LABELS } from "@/lib/labels";
import { requireUser } from "@/server/auth";
import { pendingTasks } from "@/server/queries/crm";
import { dashboard } from "@/server/queries/reports";
import { getSettings } from "@/server/settings";
import { isConnected, readConfig } from "@/server/whatsapp/config";

export const metadata: Metadata = { title: "Inicio" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function HomePage() {
  const user = await requireUser();
  const settings = await getSettings();
  const tz = settings.timezone;
  const [data, tasks] = await Promise.all([dashboard(tz, user.id), pendingTasks(user.id)]);
  const tomorrow = startOfDay(addDays(isoDay(new Date(), tz), 1), tz);
  const due = tasks.filter((t) => t.dueAt && t.dueAt < tomorrow);
  const thisMonth = data.months.at(-1)!;
  const lastMonth = data.months.at(-2)!;
  const open = data.stages.reduce((acc, s) => ({ n: acc.n + s.n, amount: acc.amount + s.amount, forecast: acc.forecast + s.forecast }), { n: 0, amount: 0, forecast: 0 });
  const connected = isConnected(readConfig(settings));

  return (
    <>
      <PageHeader title={`Hola, ${user.name.split(" ")[0]}`} />
      {!connected && user.role === "admin" && (
        <div className="mb-4">
          <Notice
            tone="warn"
            action={
              <LinkButton size="sm" href="/ajustes/whatsapp">
                Conectar WhatsApp
              </LinkButton>
            }
          >
            <strong className="font-semibold">WhatsApp está en modo de prueba.</strong> Los mensajes se guardan aquí, pero no le llegan a nadie.
          </Notice>
        </div>
      )}

      <div className="card mb-4 grid grid-cols-2 divide-line lg:grid-cols-4 lg:divide-x">
        <Stat label="Vendido este mes" value={money(thisMonth.amount, settings, true)}>
          {thisMonth.n ? plural(thisMonth.n, "venta", "ventas") : "Sin ventas todavía"} · mes pasado {money(lastMonth.amount, settings, true)}
        </Stat>
        <Stat label="Negocios abiertos" value={money(open.amount, settings, true)} href="/negocios">
          {plural(open.n, "negocio", "negocios")} · se espera cerrar {money(Math.round(open.forecast), settings, true)}
        </Stat>
        <Stat label="Tasa de cierre" value={data.closeRate === null ? "–" : percent(data.closeRate)} href="/reportes">
          {data.closedCount ? `De ${plural(data.closedCount, "negocio cerrado", "negocios cerrados")} en 90 días` : "Sin negocios cerrados en 90 días"}
        </Stat>
        <Stat label="Chats sin responder" value={String(data.waiting)} href="/bandeja" alert={data.waiting > 0}>
          {data.waiting ? "El último mensaje es del cliente" : "Todo contestado"}
        </Stat>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Esperan tu respuesta" flush action={<More href="/bandeja">Ir a la bandeja</More>}>
          {data.waitingList.length ? (
            <ul className="divide-y divide-line">
              {data.waitingList.map((c) => (
                <li key={c.id}>
                  <Link href={`/bandeja?c=${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-sunken">
                    <Avatar name={c.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{c.name}</span>
                      <span className="block truncate text-muted">{c.preview}</span>
                    </span>
                    <span className="shrink-0 text-[13px] text-muted">{timeAgo(c.since)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No hay clientes esperando">Cuando alguien escriba, aparecerá aquí.</EmptyState>
          )}
        </Card>

        <Card title="Tareas para hoy" flush action={<More href="/tareas">Ver todas</More>}>
          {due.length ? (
            <>
              <TaskList tasks={due.slice(0, 5)} compact />
              {due.length > 5 && (
                <Link href="/tareas" className="block border-t border-line px-4 py-2.5 text-[13px] font-medium text-brand hover:underline">
                  Y {due.length - 5} más
                </Link>
              )}
            </>
          ) : (
            <EmptyState title="Nada pendiente para hoy">
              {tasks.length ? `Tienes ${plural(tasks.length, "tarea", "tareas")} para más adelante.` : "Crea tareas para no olvidar un seguimiento."}
            </EmptyState>
          )}
        </Card>

        <Card title="Ventas por mes" action={<More href="/reportes">Ver reportes</More>}>
          <ColumnChart
            title="Ventas ganadas por mes"
            format="dinero"
            series={[{ name: "Ventas", color: "marca" }]}
            points={data.months.map((m) => ({ key: m.key, label: m.label, tick: m.tick, values: [m.amount], note: plural(m.n, "venta", "ventas") }))}
          />
        </Card>

        <Card title="Embudo de ventas" action={<More href="/negocios">Abrir tablero</More>}>
          <BarList
            format="dinero"
            bars={data.stages.map((s) => ({ key: s.id, label: s.name, value: s.amount, note: plural(s.n, "negocio", "negocios") }))}
          />
        </Card>

        <Card title="Actividad reciente" flush className="lg:col-span-2">
          {data.recent.length ? (
            <ul className="divide-y divide-line">
              {data.recent.map((a) => {
                const target = a.dealId
                  ? { href: `/negocios/${a.dealId}`, name: a.deal }
                  : a.contactId
                    ? { href: `/contactos/${a.contactId}`, name: a.contact }
                    : a.companyId
                      ? { href: `/empresas/${a.companyId}`, name: a.company }
                      : null;
                return (
                  <li key={a.id} className="flex items-baseline gap-3 px-4 py-2.5">
                    <span className="w-16 shrink-0 text-[13px] text-muted">{ACTIVITY_LABELS[a.kind]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 break-words">{a.body}</span>
                      <span className="text-[13px] text-muted">
                        {target && (
                          <Link href={target.href} className="font-medium text-soft hover:underline">
                            {target.name}
                          </Link>
                        )}
                        {a.user && <> · {a.user}</>}
                      </span>
                    </span>
                    <span className="shrink-0 text-[13px] text-muted">{timeAgo(a.createdAt)}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState title="Todavía no hay movimientos">Las notas, llamadas y cambios de etapa de tu equipo aparecerán aquí.</EmptyState>
          )}
        </Card>
      </div>
    </>
  );
}

const More = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="text-[13px] font-medium text-brand hover:underline">
    {children}
  </Link>
);

function Stat({ label, value, children, href, alert }: { label: string; value: string; children: ReactNode; href?: string; alert?: boolean }) {
  const body = (
    <>
      <span className="block font-medium text-soft">{label}</span>
      <span className={cx("mt-1 block text-[26px] leading-8 font-bold tracking-tight", alert && "text-alert")}>{value}</span>
      <span className="mt-0.5 block text-[13px] text-muted">{children}</span>
    </>
  );
  const box = "block min-w-0 border-line p-4 max-lg:nth-[-n+2]:border-b max-lg:odd:border-r";
  return href ? (
    <Link href={href} className={cx(box, "hover:bg-sunken")}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}
