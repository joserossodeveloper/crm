"use client";
import { useState } from "react";
import type { Stage } from "@/db/schema";
import { moveDeal } from "@/server/actions/sales";
import { ActionForm, Dialog, FormActions, useAction } from "./form";
import { LostReason } from "./forms-crm";
import { cx } from "./ui";

/** Etapas del negocio en fila: tocar una lo mueve allí. */
export function StageSteps({ dealId, stages, current }: { dealId: string; stages: Stage[]; current: string }) {
  const { run, pending } = useAction();
  const [losing, setLosing] = useState<string | null>(null);
  const at = stages.findIndex((s) => s.id === current);
  const kind = stages[at]?.kind;
  return (
    <>
      <div role="group" aria-label="Etapa del negocio" className={cx("scroll-thin flex gap-1 overflow-x-auto pb-1", pending && "opacity-60")}>
        {stages.map((s, i) => {
          const reached = kind === "abierta" && s.kind === "abierta" && i < at;
          const active = s.id === current;
          return (
            <button
              key={s.id}
              type="button"
              disabled={pending}
              aria-pressed={active}
              onClick={() => {
                if (active) return;
                if (s.kind === "perdida") setLosing(s.id);
                else run(() => moveDeal({ id: dealId, stageId: s.id }));
              }}
              className={cx(
                "min-h-10 flex-1 rounded-md px-3 font-medium whitespace-nowrap transition-colors",
                active
                  ? s.kind === "perdida"
                    ? "bg-danger text-white"
                    : "bg-brand text-white"
                  : reached
                    ? "bg-brand-soft text-brand-strong hover:bg-[#cbe6db]"
                    : "border border-line bg-surface text-soft hover:border-line-strong",
              )}
            >
              {s.name}
            </button>
          );
        })}
      </div>
      <Dialog open={!!losing} onClose={() => setLosing(null)} title="Marcar como perdido">
        {losing && (
          <ActionForm action={(data: FormData) => moveDeal({ id: dealId, stageId: losing, lostReason: String(data.get("lostReason") ?? "") })}>
            <LostReason />
            <FormActions>Marcar como perdido</FormActions>
          </ActionForm>
        )}
      </Dialog>
    </>
  );
}
