import type { Metadata } from "next";
import { ActionForm, FormActions, Input } from "@/components/form";
import { Card, PageHeader } from "@/components/ui";
import { changeAdminPassword } from "@/server/actions/platform";
import { requirePlatformAdmin } from "@/server/auth";

export const metadata: Metadata = { title: "Mi cuenta" };

export default async function AccountPage() {
  const admin = await requirePlatformAdmin();
  return (
    <>
      <PageHeader title="Mi cuenta" description={admin.email} />
      <Card title="Cambiar contraseña" className="max-w-md">
        <ActionForm action={changeAdminPassword} resetOnDone>
          <input type="hidden" name="username" autoComplete="username" value={admin.email} readOnly />
          <Input label="Contraseña actual" name="current" type="password" autoComplete="current-password" required />
          <Input label="Contraseña nueva" name="password" type="password" autoComplete="new-password" hint="Al menos 8 caracteres." required />
          <FormActions>Cambiar contraseña</FormActions>
        </ActionForm>
      </Card>
    </>
  );
}
