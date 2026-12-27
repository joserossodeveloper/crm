import type { ReactNode } from "react";
import { AdminBar } from "@/components/admin";
import { requirePlatformAdmin } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <>
      <AdminBar name={admin.name} />
      <main className="mx-auto w-full max-w-5xl p-4 pb-16 md:p-6">{children}</main>
    </>
  );
}
