import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { Board } from "@/components/board";
import { FilterSearch, FilterSelect } from "@/components/filters";
import { DialogButton } from "@/components/form";
import { DealForm } from "@/components/forms-crm";
import { PageHeader } from "@/components/ui";
import { money } from "@/lib/format";
import type { SearchParams } from "@/lib/params";
import { requireUser } from "@/server/auth";
import { boardDeals, getStages, getTeam } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Negocios" };

export default async function DealsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireUser();
  const params = await searchParams;
  const [stages, deals, team, settings] = await Promise.all([getStages(), boardDeals(params), getTeam(), getSettings()]);
  const byId = new Map(stages.map((s) => [s.id, s]));
  const open = deals.filter((d) => byId.get(d.stageId)?.kind === "abierta");
  const total = open.reduce((n, d) => n + d.amount, 0);
  const expected = open.reduce((n, d) => n + (d.amount * (byId.get(d.stageId)?.probability ?? 0)) / 100, 0);
  return (
    <>
      <PageHeader
        title="Negocios"
        description={
          open.length
            ? `${open.length} abiertos por ${money(total, settings)}. Según la probabilidad de cada etapa, se esperan ${money(Math.round(expected), settings)}.`
            : "Sigue cada venta desde la primera consulta hasta el cierre."
        }
      >
        <DialogButton variant="primary" title="Nuevo negocio" label={<><Plus size={16} aria-hidden /> Nuevo negocio</>}>
          <DealForm stages={stages} />
        </DialogButton>
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="flex max-w-md min-w-0 flex-1 basis-56">
          <FilterSearch placeholder="Negocio, contacto o empresa" />
        </div>
        <FilterSelect name="responsable" label="Responsable" options={[...team.map((u): [string, string] => [u.id, u.name]), ["nadie", "Sin asignar"]]} />
      </div>
      <Board stages={stages} deals={deals} />
      <p className="mt-3 text-[13px] text-muted">Las columnas de cierre muestran los últimos 30 días. El resto está en Reportes.</p>
    </>
  );
}
