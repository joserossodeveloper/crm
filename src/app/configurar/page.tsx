import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EntryCard } from "@/components/entry";
import { ActionForm, Input, SubmitButton } from "@/components/form";
import { setup } from "@/server/actions/platform";
import { hasAdmins } from "@/server/auth";

// Depende de la base de datos: no se puede generar al compilar.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Configuración inicial" };

export default async function SetupPage() {
  if (await hasAdmins()) redirect("/entrar");
  return (
    <EntryCard title="Prepara tu plataforma" description="Crea tu cuenta de administrador. Con ella darás de alta a las empresas que usarán el CRM.">
      <ActionForm action={setup}>
        <Input label="Tu nombre" name="name" required autoFocus autoComplete="name" />
        <Input label="Tu correo" name="email" type="email" required autoComplete="username" />
        <Input label="Contraseña" name="password" type="password" required autoComplete="new-password" hint="Al menos 8 caracteres." />
        <SubmitButton className="w-full">Crear mi cuenta</SubmitButton>
      </ActionForm>
    </EntryCard>
  );
}
