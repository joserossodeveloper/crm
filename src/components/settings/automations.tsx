"use client";
import { useState } from "react";
import type { BusinessHours } from "@/db/schema";
import { WEEKDAYS } from "@/lib/labels";
import { saveAutomations } from "@/server/actions/settings";
import { ActionForm, Checkbox, FormActions, Textarea } from "../form";
import { Card } from "../ui";

type Values = {
  autoAssign: boolean;
  autoCreateDeal: boolean;
  welcomeEnabled: boolean;
  welcomeMessage: string | null;
  awayEnabled: boolean;
  awayMessage: string | null;
  businessHours: BusinessHours | null;
};

const USUAL: BusinessHours = Object.fromEntries(
  WEEKDAYS.map(([day]) => [day, day === "0" || day === "6" ? null : { from: "09:00", to: "18:00" }]),
);

export function AutomationsForm({ values }: { values: Values }) {
  const [hours, setHours] = useState<BusinessHours>(values.businessHours ?? USUAL);
  const submit = (data: FormData) =>
    saveAutomations({
      autoAssign: data.has("autoAssign"),
      autoCreateDeal: data.has("autoCreateDeal"),
      welcomeEnabled: data.has("welcomeEnabled"),
      welcomeMessage: String(data.get("welcomeMessage") ?? ""),
      awayEnabled: data.has("awayEnabled"),
      awayMessage: String(data.get("awayMessage") ?? ""),
      businessHours: hours,
    });
  return (
    <ActionForm action={submit} className="space-y-4">
      <Card title="Cuando escribe un cliente nuevo">
        <div className="space-y-4">
          <Checkbox name="autoAssign" defaultChecked={values.autoAssign} label="Asignar el chat a un vendedor" hint="Se reparten por turnos entre los vendedores activos." />
          <Checkbox name="autoCreateDeal" defaultChecked={values.autoCreateDeal} label="Crear un negocio en el embudo" hint="Aparece en la primera etapa, listo para darle seguimiento." />
          <Checkbox name="welcomeEnabled" defaultChecked={values.welcomeEnabled} label="Enviar un mensaje de bienvenida" />
          <Textarea
            label="Mensaje de bienvenida"
            name="welcomeMessage"
            defaultValue={values.welcomeMessage ?? "¡Hola, {nombre}! Gracias por escribirnos. En un momento te atiende una persona de nuestro equipo."}
            hint="Escribe {nombre} donde quieras el nombre del cliente."
          />
        </div>
      </Card>
      <Card title="Fuera de horario">
        <div className="space-y-4">
          <Checkbox name="awayEnabled" defaultChecked={values.awayEnabled} label="Avisar cuando esté cerrado" hint="Se envía como máximo una vez cada 12 horas por cliente." />
          <Textarea
            label="Mensaje fuera de horario"
            name="awayMessage"
            defaultValue={values.awayMessage ?? "Hola, {nombre}. En este momento estamos fuera de horario. Te respondemos en cuanto abramos."}
          />
          <fieldset>
            <legend className="mb-2 font-medium">Horario de atención</legend>
            <ul className="space-y-2">
              {WEEKDAYS.map(([day, label]) => {
                const slot = hours[day];
                const set = (value: { from: string; to: string } | null) => setHours((h) => ({ ...h, [day]: value }));
                return (
                  <li key={day} className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
                    <label className="flex w-32 items-center gap-2.5">
                      <input type="checkbox" checked={!!slot} onChange={(e) => set(e.target.checked ? { from: "09:00", to: "18:00" } : null)} className="size-[18px] accent-brand" />
                      {label}
                    </label>
                    {slot ? (
                      <span className="flex items-center gap-2">
                        <input type="time" aria-label={`${label}: abre`} value={slot.from} onChange={(e) => set({ ...slot, from: e.target.value })} className="control w-36" />
                        <span className="text-muted">a</span>
                        <input type="time" aria-label={`${label}: cierra`} value={slot.to} onChange={(e) => set({ ...slot, to: e.target.value })} className="control w-36" />
                      </span>
                    ) : (
                      <span className="text-muted">Cerrado</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </div>
      </Card>
      <FormActions />
    </ActionForm>
  );
}
