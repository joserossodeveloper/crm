import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { ActionForm, ConfirmButton, FormActions, Input, Select, Textarea } from "@/components/form";
import { Card, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { contacts, deals, products } from "@/db/schema";
import { COUNTRIES, CURRENCIES, TIMEZONES } from "@/lib/labels";
import { removeDemoData, saveGeneral } from "@/server/actions/settings";
import { requireUser, tenantRedirect } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { scoped } from "@/server/tenants";

export const metadata: Metadata = { title: "Ajustes" };

const hasDemoData = scoped(async () => {
  const found = await Promise.all(
    [contacts, deals, products].map((table) => db.select({ id: table.id }).from(table).where(eq(table.isDemo, true)).limit(1)),
  );
  return found.some((rows) => rows.length);
});

export default async function GeneralPage() {
  const user = await requireUser();
  if (user.role !== "admin") await tenantRedirect("/ajustes/perfil");
  const [s, demo] = await Promise.all([getSettings(), hasDemoData()]);
  const zones = TIMEZONES.includes(s.timezone) ? TIMEZONES : [s.timezone, ...TIMEZONES];
  return (
    <>
      <PageHeader title="Empresa" description="Estos datos aparecen en tus cotizaciones." />
      <Card>
        <ActionForm action={saveGeneral} className="grid gap-4 sm:grid-cols-2">
          <Input label="Nombre de la empresa" name="companyName" defaultValue={s.companyName} required className="sm:col-span-2" />
          <Input label="Identificación fiscal" name="companyTaxId" defaultValue={s.companyTaxId ?? ""} hint="RFC, RUC, NIT, CUIT, RNC…" />
          <Input label="Teléfono" name="companyPhone" type="tel" defaultValue={s.companyPhone ?? ""} />
          <Input label="Correo" name="companyEmail" type="email" defaultValue={s.companyEmail ?? ""} />
          <Input label="Dirección" name="companyAddress" defaultValue={s.companyAddress ?? ""} />
          <Select label="País" name="country" defaultValue={s.country} hint="Se usa para leer los teléfonos sin código de país.">
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select label="Moneda" name="currency" defaultValue={s.currency}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
          <Select label="Zona horaria" name="timezone" defaultValue={s.timezone} className="sm:col-span-2">
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </Select>
          <h2 className="mt-2 border-t border-line pt-4 font-semibold sm:col-span-2">Cotizaciones</h2>
          <Input label="Prefijo del número" name="quotePrefix" defaultValue={s.quotePrefix} hint={`La próxima será ${s.quotePrefix}${String(s.quoteNextNumber).padStart(4, "0")}`} />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Impuesto" name="taxName" defaultValue={s.taxName} required />
            <Input label="Porcentaje" name="taxRate" type="number" min={0} max={100} step="0.01" inputMode="decimal" defaultValue={s.taxRate} />
          </div>
          <Textarea label="Condiciones" name="quoteTerms" rows={4} defaultValue={s.quoteTerms ?? ""} className="sm:col-span-2" hint="Formas de pago, garantía, plazos de entrega. Se copian en cada cotización nueva." />
          <div className="sm:col-span-2">
            <FormActions />
          </div>
        </ActionForm>
      </Card>
      {demo && (
        <Card title="Datos de ejemplo" className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-[52ch] text-muted">El CRM tiene clientes, ventas y chats ficticios. Bórralos cuando quieras empezar con los tuyos.</p>
            <ConfirmButton
              label="Borrar datos de ejemplo"
              variant="danger"
              title="Borrar datos de ejemplo"
              description="Se borran solo los registros ficticios, junto con las notas y mensajes que les hayas agregado. Lo que creaste tú se conserva."
              confirm="Borrar datos de ejemplo"
              action={removeDemoData.bind(null, {})}
            />
          </div>
        </Card>
      )}
    </>
  );
}
