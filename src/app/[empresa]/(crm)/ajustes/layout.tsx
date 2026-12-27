import type { ReactNode } from "react";
import { SettingsNav } from "@/components/settings/nav";
import { requireUser } from "@/server/auth";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <div className="gap-8 md:flex md:items-start">
      <SettingsNav admin={user.role === "admin"} />
      <div className="mt-3 min-w-0 max-w-3xl flex-1 md:mt-0">{children}</div>
    </div>
  );
}
