import type { Metadata } from "next";
import { ActionForm, FormActions, Input } from "@/components/form";
import { Card, PageHeader } from "@/components/ui";
import { changePassword, saveProfile } from "@/server/actions/auth";
import { requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Mi perfil" };

export default async function ProfilePage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Mi perfil" />
      <div className="space-y-4">
        <Card title="Tus datos">
          <ActionForm action={saveProfile}>
            <Input label="Nombre" name="name" required defaultValue={user.name} autoComplete="name" />
            <Input label="Correo" name="email" type="email" required defaultValue={user.email} autoComplete="email" hint="Lo usas para entrar al CRM." />
            <FormActions />
          </ActionForm>
        </Card>
        <Card title="Contraseña">
          <ActionForm action={changePassword} resetOnDone>
            <Input label="Contraseña actual" name="current" type="password" required autoComplete="current-password" />
            <Input label="Contraseña nueva" name="password" type="password" required autoComplete="new-password" hint="Al menos 8 caracteres." />
            <FormActions>Cambiar contraseña</FormActions>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
