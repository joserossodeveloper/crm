import type { Metadata } from "next";
import { Credentials, EntryCard } from "@/components/entry";
import { ActionForm } from "@/components/form";
import { login } from "@/server/actions/auth";
import { currentUser, tenantRedirect } from "@/server/auth";
import { getSettings } from "@/server/settings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage() {
  if (await currentUser()) await tenantRedirect("/");
  const { companyName } = await getSettings();
  return (
    <EntryCard title={companyName} description="Entra con tu correo para ver a tus clientes.">
      <ActionForm action={login}>
        <Credentials />
      </ActionForm>
      <p className="mt-5 text-[13px] text-muted">
        ¿Olvidaste tu contraseña? Un administrador de tu empresa puede asignarte otra en Ajustes &gt; Equipo.
      </p>
    </EntryCard>
  );
}
