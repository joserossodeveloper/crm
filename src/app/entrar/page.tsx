import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GeneralEntry } from "@/components/entry";
import { hasAdmins } from "@/server/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entrar" };

export default async function EntryPage() {
  if (!(await hasAdmins())) redirect("/configurar");
  return <GeneralEntry />;
}
