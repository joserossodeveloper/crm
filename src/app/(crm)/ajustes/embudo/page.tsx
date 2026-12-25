import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { DealStage } from "@/components/badges";
import { ActionForm, ConfirmButton, DialogButton, FormActions, Input } from "@/components/form";
import { MoveStage } from "@/components/settings/stages";
import { Card, PageHeader } from "@/components/ui";
import type { Stage } from "@/db/schema";
import { deleteStage, saveStage } from "@/server/actions/settings";
import { requireAdmin } from "@/server/auth";
import { getStages } from "@/server/queries/crm";

export const metadata: Metadata = { title: "Embudo de ventas" };

const StageForm = ({ stage }: { stage?: Stage }) => (
  <ActionForm action={saveStage}>
    <input type="hidden" name="id" value={stage?.id ?? ""} />
    <Input label="Nombre" name="name" required defaultValue={stage?.name} />
    {stage && stage.kind !== "abierta" ? (
      <input type="hidden" name="probability" value={stage.probability} />
    ) : (
      <Input
        label="Probabilidad de cierre (%)"
        name="probability"
        type="number"
        min={0}
        max={100}
        required
        defaultValue={stage?.probability ?? 50}
        hint="Se usa para estimar cuánto vas a vender."
      />
    )}
    <FormActions />
  </ActionForm>
);

export default async function PipelinePage() {
  await requireAdmin();
  const stages = await getStages();
  const open = stages.filter((s) => s.kind === "abierta");
  return (
    <>
      <PageHeader title="Embudo de ventas" description="Las etapas por las que pasa un negocio, desde el primer contacto hasta el cierre.">
        <DialogButton variant="primary" title="Nueva etapa" label={<><Plus size={16} aria-hidden /> Nueva etapa</>}>
          <StageForm />
        </DialogButton>
      </PageHeader>
      <Card flush>
        <ul className="divide-y divide-line">
          {stages.map((s) => (
            <li key={s.id} className="flex min-h-14 items-center gap-2 py-1.5 pr-2 pl-4">
              <span className="min-w-0 flex-1">
                <span className="font-semibold break-words">{s.name}</span>{" "}
                {s.kind === "abierta" ? (
                  <span className="num text-[13px] text-muted">{s.probability} %</span>
                ) : (
                  <DealStage name={s.kind === "ganada" ? "Cierre ganado" : "Cierre perdido"} kind={s.kind} />
                )}
              </span>
              {s.kind === "abierta" && <MoveStage id={s.id} name={s.name} first={s.id === open[0]?.id} last={s.id === open.at(-1)?.id} />}
              <DialogButton iconOnly={`Editar ${s.name}`} label={<Pencil size={16} />} title="Editar etapa">
                <StageForm stage={s} />
              </DialogButton>
              {s.kind === "abierta" && (
                <ConfirmButton
                  iconOnly={`Borrar ${s.name}`}
                  label={<Trash2 size={16} />}
                  title="Borrar etapa"
                  description={`Se borrará la etapa “${s.name}”. Debe estar vacía.`}
                  confirm="Borrar etapa"
                  action={deleteStage.bind(null, { id: s.id })}
                />
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
