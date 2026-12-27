"use client";
import { CalendarClock, Mail, MessageCircle, Phone, Trash2, Users } from "lucide-react";
import Link from "@/components/link";
import { useOptimistic, useState } from "react";
import { dayLabel, formatTime } from "@/lib/format";
import { deleteTask, toggleTask } from "@/server/actions/sales";
import type { TaskRow } from "@/server/queries/crm";
import { useApp } from "./context";
import { ConfirmButton, Dialog, useAction } from "./form";
import { TaskForm } from "./forms-crm";
import { Badge, cx } from "./ui";

const ICONS = { llamada: Phone, whatsapp: MessageCircle, reunion: Users, correo: Mail, otra: CalendarClock } as const;

export function TaskList({ tasks, compact }: { tasks: TaskRow[]; compact?: boolean }) {
  const [editing, setEditing] = useState<TaskRow | null>(null);
  return (
    <>
      <ul className="divide-y divide-line">
        {tasks.map((t) => (
          <TaskItem key={t.id} task={t} compact={compact} onEdit={() => setEditing(t)} />
        ))}
      </ul>
      <Dialog open={!!editing} onClose={() => setEditing(null)} title="Editar tarea">
        {editing && <TaskForm task={editing} />}
      </Dialog>
    </>
  );
}

function TaskItem({ task, compact, onEdit }: { task: TaskRow; compact?: boolean; onEdit: () => void }) {
  const { region } = useApp();
  const { run } = useAction();
  const [done, setDone] = useOptimistic(!!task.completedAt);
  const overdue = !done && !!task.dueAt && new Date(task.dueAt) < new Date();
  const Icon = ICONS[task.type];
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <input
        type="checkbox"
        checked={done}
        aria-label={`${done ? "Reabrir" : "Completar"}: ${task.title}`}
        onChange={(e) => {
          const next = e.target.checked;
          run(async () => {
            setDone(next);
            return toggleTask({ id: task.id, done: next });
          });
        }}
        className="mt-0.5 size-5 shrink-0 accent-brand"
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onEdit}
          className={cx("text-left font-medium break-words hover:underline", done && "text-muted line-through")}
        >
          {task.title}
        </button>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
          <span className="inline-flex items-center gap-1">
            <Icon size={13} aria-hidden />
            {task.dueAt ? (
              <span className={cx(overdue && "font-semibold text-alert")} suppressHydrationWarning>
                {dayLabel(task.dueAt, region.timezone)}, {formatTime(task.dueAt, region.timezone)}
              </span>
            ) : (
              "Sin fecha"
            )}
          </span>
          {task.contactId && task.contact && (
            <Link href={`/contactos/${task.contactId}`} className="text-soft underline-offset-2 hover:underline">
              {task.contact}
            </Link>
          )}
          {!compact && task.dealId && task.deal && (
            <Link href={`/negocios/${task.dealId}`} className="text-soft underline-offset-2 hover:underline">
              {task.deal}
            </Link>
          )}
          {!compact && task.assignee && <span>{task.assignee}</span>}
        </div>
      </div>
      {task.priority === "alta" && !done && <Badge tone="alert">Alta</Badge>}
      {!compact && (
        <ConfirmButton
          iconOnly="Borrar tarea"
          label={<Trash2 size={16} />}
          title="Borrar tarea"
          description={`Se borrará “${task.title}”.`}
          confirm="Borrar"
          action={() => deleteTask({ id: task.id })}
        />
      )}
    </li>
  );
}
