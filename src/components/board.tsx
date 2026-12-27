"use client";
import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { AlarmClock, Plus } from "lucide-react";
import Link from "@/components/link";
import { startTransition, useEffect, useId, useOptimistic, useRef, useState } from "react";
import type { Stage } from "@/db/schema";
import { formatDay, isoDay, money } from "@/lib/format";
import { moveDeal } from "@/server/actions/sales";
import type { BoardDeal } from "@/server/queries/crm";
import { useApp } from "./context";
import { ActionForm, Dialog, DialogButton, FormActions, useAction } from "./form";
import { DealForm, LostReason } from "./forms-crm";
import { Avatar, cx } from "./ui";

type Move = { id: string; stageId: string; position: number };

export function Board({ stages, deals }: { stages: Stage[]; deals: BoardDeal[] }) {
  const { region } = useApp();
  const { run } = useAction();
  const dndId = useId();
  const [items, move] = useOptimistic(deals, (list, m: Move) =>
    list.map((d) => (d.id === m.id ? { ...d, ...m } : d)).sort((a, b) => a.position - b.position),
  );
  const [dragging, setDragging] = useState<BoardDeal | null>(null);
  const [losing, setLosing] = useState<Move | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // En el celular hay que mantener presionado, para poder desplazar el tablero sin mover tarjetas.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const commit = (m: Move) =>
    run(async () => {
      move(m);
      return moveDeal(m);
    });

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const deal = dragging;
    setDragging(null);
    if (!over || !deal) return;
    const target = String(over.id);
    const overDeal = items.find((d) => d.id === target);
    const stageId = overDeal?.stageId ?? target;
    if (!stages.some((s) => s.id === stageId) || target === String(active.id)) return;
    const column = items.filter((d) => d.stageId === stageId && d.id !== deal.id);
    // Se inserta antes de la tarjeta de destino, o después si viene desde arriba en la misma columna.
    let index = overDeal ? column.findIndex((d) => d.id === overDeal.id) : column.length;
    if (overDeal && deal.stageId === stageId && deal.position < overDeal.position) index++;
    const before = column[index - 1]?.position;
    const after = column[index]?.position;
    const position =
      before !== undefined && after !== undefined ? (before + after) / 2 : before !== undefined ? before + 1 : after !== undefined ? after - 1 : 0;
    const next = { id: deal.id, stageId, position };
    const lost = stages.find((s) => s.id === stageId)?.kind === "perdida";
    if (lost && deal.stageId !== stageId) setLosing(next);
    else commit(next);
  };

  return (
    <>
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={({ active }) => setDragging(items.find((d) => d.id === active.id) ?? null)}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
        accessibility={{
          screenReaderInstructions: {
            draggable: "Para mover el negocio, presiona Espacio, usa las flechas y vuelve a presionar Espacio. Escape cancela.",
          },
          announcements: {
            onDragStart: () => "Negocio tomado.",
            onDragOver: ({ over }) => (over ? `Sobre ${stages.find((s) => s.id === over.id)?.name ?? "otra tarjeta"}.` : undefined),
            onDragEnd: ({ over }) => (over ? "Negocio soltado." : "Negocio devuelto a su lugar."),
            onDragCancel: () => "Movimiento cancelado.",
          },
        }}
      >
        <div className="scroll-thin -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-3 md:-mx-6 md:snap-none md:scroll-px-6 md:px-6">
          {stages.map((stage) => {
            const list = items.filter((d) => d.stageId === stage.id);
            return (
              <Column key={stage.id} stage={stage} count={list.length} total={money(list.reduce((n, d) => n + d.amount, 0), region, true)} stages={stages}>
                {list.map((d) => (
                  <DraggableCard key={d.id} deal={d} open={stage.kind === "abierta"} />
                ))}
              </Column>
            );
          })}
        </div>
        <DragOverlay dropAnimation={null}>{dragging && <DealCard deal={dragging} open lifted />}</DragOverlay>
      </DndContext>

      <Dialog open={!!losing} onClose={() => setLosing(null)} title="Marcar como perdido">
        {losing && (
          <ActionForm
            action={(data: FormData) => {
              startTransition(() => move(losing));
              return moveDeal({ ...losing, lostReason: String(data.get("lostReason") ?? "") });
            }}
          >
            <LostReason />
            <p className="text-muted">Saber el motivo te ayuda a ver en Reportes qué está frenando tus ventas.</p>
            <FormActions>Marcar como perdido</FormActions>
          </ActionForm>
        )}
      </Dialog>
    </>
  );
}

function Column({ stage, count, total, stages, children }: { stage: Stage; count: number; total: string; stages: Stage[]; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const bar = stage.kind === "ganada" ? "bg-brand" : stage.kind === "perdida" ? "bg-danger" : "bg-line-strong";
  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      className={cx("flex w-[78vw] shrink-0 snap-start flex-col rounded-card bg-[#e4eae7] sm:w-68", isOver && "outline-2 outline-brand")}
    >
      <div aria-hidden className={cx("h-1 rounded-t-card", bar)} />
      <header className="flex items-start justify-between gap-2 px-3 pt-2.5 pb-2">
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{stage.name}</h2>
          <p className="num text-[13px] text-muted">
            {count} · {total}
          </p>
        </div>
        {stage.kind === "abierta" && (
          <DialogButton iconOnly={`Nuevo negocio en ${stage.name}`} label={<Plus size={17} />} title="Nuevo negocio">
            <DealForm stages={stages} stageId={stage.id} />
          </DialogButton>
        )}
      </header>
      <div className="scroll-thin flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2 md:max-h-[calc(100dvh-330px)]">{children}</div>
    </section>
  );
}

function DraggableCard({ deal, open }: { deal: BoardDeal; open: boolean }) {
  const drag = useDraggable({ id: deal.id });
  const drop = useDroppable({ id: deal.id });
  const moved = useRef(false);
  useEffect(() => {
    if (drag.isDragging) moved.current = true;
  }, [drag.isDragging]);
  return (
    <div
      ref={(el) => {
        drag.setNodeRef(el);
        drop.setNodeRef(el);
      }}
      {...drag.listeners}
      {...drag.attributes}
      aria-label={`Mover ${deal.title}`}
      aria-roledescription="tarjeta que se puede mover"
      onPointerDownCapture={() => (moved.current = false)}
      // Al soltar una tarjeta no debe abrirse el negocio.
      onClickCapture={(e) => moved.current && e.preventDefault()}
      className={cx("rounded-md", drag.isDragging && "opacity-35", drop.isOver && !drag.isDragging && "outline-2 outline-brand")}
    >
      <DealCard deal={deal} open={open} />
    </div>
  );
}

function DealCard({ deal, open, lifted }: { deal: BoardDeal; open: boolean; lifted?: boolean }) {
  const { region } = useApp();
  const late = open && !!deal.expectedClose && deal.expectedClose < isoDay(new Date(), region.timezone);
  return (
    <article className={cx("relative cursor-grab rounded-md border border-line bg-surface p-3 select-none hover:border-line-strong", lifted && "cursor-grabbing shadow-pop")}>
      <Link href={`/negocios/${deal.id}`} draggable={false} className="font-semibold break-words after:absolute after:inset-0">
        {deal.title}
      </Link>
      {(deal.contact || deal.company) && (
        <p className="mt-0.5 truncate text-[13px] text-muted">{[deal.contact, deal.company].filter(Boolean).join(" · ")}</p>
      )}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className="num font-semibold">{money(deal.amount, region)}</span>
        <span className="flex items-center gap-2 text-[13px]">
          {deal.overdueTasks > 0 && open && (
            <span className="inline-flex items-center gap-1 font-semibold text-alert" title="Tareas vencidas">
              <AlarmClock size={13} aria-hidden /> {deal.overdueTasks}
              <span className="sr-only"> tareas vencidas</span>
            </span>
          )}
          {open && deal.expectedClose && (
            <span className={late ? "font-semibold text-alert" : "text-muted"} title={late ? "La fecha de cierre ya pasó" : "Cierre previsto"}>
              {formatDay(deal.expectedClose).replace(/ (de )?\d{4}$/, "")}
            </span>
          )}
          {deal.owner && (
            <span title={deal.owner}>
              <Avatar name={deal.owner} size={22} />
            </span>
          )}
        </span>
      </div>
    </article>
  );
}
