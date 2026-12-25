import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, Checkbox, Input, Select, SubmitButton } from "@/components/form";
import { COUNTRIES } from "@/lib/labels";
import { setup } from "@/server/actions/auth";
import { hasUsers } from "@/server/auth";

// Depende de la base de datos: no se puede generar al compilar.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Configuración inicial" };

export default async function SetupPage() {
  if (await hasUsers()) redirect("/entrar");
  return (
    <main className="flex min-h-dvh items-center justify-center bg-rail p-4">
      <div className="w-full max-w-lg rounded-card bg-surface p-6 shadow-pop">
        <h1 className="text-xl font-bold tracking-tight">Prepara tu CRM</h1>
        <p className="mt-1 mb-5 text-muted">Crea tu empresa y tu cuenta de administrador. Después podrás invitar a tu equipo.</p>
        <ActionForm action={setup} className="grid gap-4 sm:grid-cols-2">
          <Input label="Nombre de la empresa" name="companyName" autoFocus required className="sm:col-span-2" autoComplete="organization" />
          <Select
            label="País"
            name="country"
            defaultValue=""
            required
            className="sm:col-span-2"
            hint="Define la moneda, la hora y el código telefónico. Puedes cambiarlo después."
          >
            <option value="" disabled>
              Elige tu país
            </option>
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Select>
          <Input label="Tu nombre" name="name" required autoComplete="name" />
          <Input label="Tu correo" name="email" type="email" required autoComplete="username" />
          <Input
            label="Contraseña"
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            hint="Al menos 8 caracteres."
            className="sm:col-span-2"
          />
          <Checkbox
            name="demo"
            label="Cargar datos de ejemplo"
            hint="Clientes, ventas y chats ficticios para conocer el CRM. Se borran con un clic en Ajustes."
            className="sm:col-span-2"
            defaultChecked
          />
          <SubmitButton className="sm:col-span-2">Crear mi CRM</SubmitButton>
        </ActionForm>
      </div>
    </main>
  );
}
