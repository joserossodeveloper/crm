import type { Metadata } from "next";
import { Suspense } from "react";
import { Inbox } from "@/components/inbox/inbox";
import { requireUser } from "@/server/auth";
import { getStages, getTags } from "@/server/queries/crm";
import { getQuickReplies, getTemplates } from "@/server/queries/inbox";

export const metadata: Metadata = { title: "Bandeja" };

export default async function InboxPage() {
  await requireUser();
  const [templates, quickReplies, tags, stages] = await Promise.all([getTemplates(), getQuickReplies(), getTags(), getStages()]);
  return (
    <Suspense>
      <Inbox templates={templates} quickReplies={quickReplies} tags={tags} stages={stages} />
    </Suspense>
  );
}
