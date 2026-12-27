import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Credentials, EntryCard } from "@/components/entry";
import { ActionForm } from "@/components/form";
import { adminLogin } from "@/server/actions/platform";
import { currentAdmin, hasAdmins } from "@/server/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Administración" };

export default async function AdminLoginPage() {
  if (!(await hasAdmins())) redirect("/configurar");
  if (await currentAdmin()) redirect("/admin");
  return (
    <EntryCard title="Administración de la plataforma" description="Para quien da de alta a las empresas. Si trabajas en una de ellas, usa la dirección que te dieron.">
      <ActionForm action={adminLogin}>
        <Credentials />
      </ActionForm>
    </EntryCard>
  );
}
