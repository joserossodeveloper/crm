import type { Metadata } from "next";
import { AutomationsForm } from "@/components/settings/automations";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/server/auth";
import { getSettings } from "@/server/settings";

export const metadata: Metadata = { title: "Automatizaciones" };

export default async function AutomationsPage() {
  await requireAdmin();
  const { autoAssign, autoCreateDeal, welcomeEnabled, welcomeMessage, awayEnabled, awayMessage, businessHours } = await getSettings();
  return (
    <>
      <PageHeader title="Automatizaciones" description="Lo que el CRM hace solo cuando llega un mensaje de WhatsApp." />
      <AutomationsForm values={{ autoAssign, autoCreateDeal, welcomeEnabled, welcomeMessage, awayEnabled, awayMessage, businessHours }} />
    </>
  );
}
