import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { DialogButton } from "@/components/form";
import { TaskForm } from "@/components/forms-crm";
import { TaskList } from "@/components/tasks";
import { Card, cx, EmptyState, PageHeader } from "@/components/ui";
import { isoDay } from "@/lib/format";
import type { SearchParams } from "@/lib/params";
import { requireUser } from "@/server/auth";
import { doneTasks, pendingTasks, type TaskRow } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";
import Link from "@/components/link";

export const metadata: Metadata = { title: "Tareas" };

export default async function TasksPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const { ver } = await searchParams;
  const owner = ver === "equipo" ? null : user.id;
  const [tasks, settings] = await Promise.all([ver === "hechas" ? doneTasks(user.id) : pendingTasks(owner), getSettings()]);
  const now = new Date();
  const today = isoDay(now, settings.timezone);
  const groupOf = (t: TaskRow) => {
    if (!t.dueAt) return "Sin fecha";
    if (t.dueAt < now) return "Vencidas";
    return isoDay(t.dueAt, settings.timezone) === today ? "Hoy" : "Próximas";
  };
  const groups = ver === "hechas" ? [["Completadas", tasks] as const] : (["Vencidas", "Hoy", "Próximas", "Sin fecha"] as const).map((g) => [g, tasks.filter((t) => groupOf(t) === g)] as const);
  const create = (
    <DialogButton variant="primary" title="Nueva tarea" label={<><Plus size={16} aria-hidden /> Nueva tarea</>}>
      <TaskForm />
    </DialogButton>
  );
  return (
    <>
      <PageHeader title="Tareas">{create}</PageHeader>
      <nav aria-label="Qué tareas ver" className="mb-4 flex gap-1">
        {(
          [
            ["", "Mis tareas"],
            ["equipo", "Todo el equipo"],
            ["hechas", "Completadas"],
          ] as const
        ).map(([key, label]) => (
          <Link
            key={key}
            href={key ? `/tareas?ver=${key}` : "/tareas"}
            aria-current={(ver ?? "") === key ? "page" : undefined}
            className={cx("rounded-md px-3 py-1.5 font-medium", (ver ?? "") === key ? "bg-brand-soft text-brand-strong" : "text-muted hover:text-ink")}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tasks.length === 0 ? (
        <Card>
          <EmptyState title={ver === "hechas" ? "Nada completado todavía" : "No tienes tareas pendientes"} action={ver === "hechas" ? undefined : create}>
            Las tareas te recuerdan a quién llamar y cuándo dar seguimiento.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid max-w-4xl gap-4">
          {groups
            .filter(([, list]) => list.length)
            .map(([title, list]) => (
              <Card
                key={title}
                flush
                title={
                  <span className={title === "Vencidas" ? "text-alert" : undefined}>
                    {title} <span className="num font-normal text-muted">{list.length}</span>
                  </span>
                }
              >
                <TaskList tasks={list} />
              </Card>
            ))}
        </div>
      )}
    </>
  );
}
