import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, Input, SubmitButton } from "@/components/form";
import { login } from "@/server/actions/auth";
import { currentUser, hasUsers } from "@/server/auth";
import { getSettings } from "@/server/settings";

// Depende de la base de datos: no se puede generar al compilar.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage() {
  if (!(await hasUsers())) redirect("/configurar");
  if (await currentUser()) redirect("/");
  const { companyName } = await getSettings();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-rail p-4">
      <div className="w-full max-w-sm rounded-card bg-surface p-6 shadow-pop">
        <h1 className="text-xl font-bold tracking-tight">{companyName}</h1>
        <p className="mt-1 mb-5 text-muted">Entra con tu correo para ver a tus clientes.</p>
        <ActionForm action={login}>
          <Input label="Correo" name="email" type="email" autoComplete="username" autoFocus required />
          <Input label="Contraseña" name="password" type="password" autoComplete="current-password" required />
          <SubmitButton className="w-full">Entrar</SubmitButton>
        </ActionForm>
        <p className="mt-5 text-[13px] text-muted">
          ¿Olvidaste tu contraseña? Un administrador puede asignarte otra en Ajustes &gt; Equipo.
        </p>
      </div>
    </main>
  );
}
