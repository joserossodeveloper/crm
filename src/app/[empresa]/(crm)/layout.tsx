import type { ReactNode } from "react";
import { AppProvider } from "@/components/context";
import { Shell } from "@/components/shell";
import { requireUser } from "@/server/auth";
import { getTeam } from "@/server/queries/crm";
import { getSettings } from "@/server/settings";
import { isConnected, readConfig } from "@/server/whatsapp/config";

export const dynamic = "force-dynamic";

export default async function CrmLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const [settings, team] = await Promise.all([getSettings(), getTeam()]);
  return (
    <AppProvider
      value={{
        user,
        team,
        region: { currency: settings.currency, country: settings.country, timezone: settings.timezone },
        waConnected: isConnected(readConfig(settings)),
      }}
    >
      <Shell companyName={settings.companyName}>{children}</Shell>
    </AppProvider>
  );
}
