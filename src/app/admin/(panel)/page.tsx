import type { Metadata } from "next";
import { NewTenantButton, TenantActions } from "@/components/admin";
import { Avatar, Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { requirePlatformAdmin } from "@/server/auth";
import { listTenants, oldSlugs, type TenantRow } from "@/server/provision";
import { appUrl } from "@/server/url";

export const metadata: Metadata = { title: "Empresas" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const summary = (t: TenantRow) =>
  [
    plural(t.people, "persona", "personas"),
    plural(t.contacts, "contacto", "contactos"),
    t.whatsapp ? `WhatsApp ${t.whatsapp}` : "sin WhatsApp conectado",
    t.lastMessageAt && `último mensaje ${timeAgo(t.lastMessageAt)}`,
  ]
    .filter(Boolean)
    .join(" · ");

export default async function TenantsPage() {
  await requirePlatformAdmin();
  const [list, base] = await Promise.all([listTenants(), appUrl()]);
  const former = await oldSlugs(list.map((t) => t.id));
  const host = base.replace(/^https?:\/\//, "");
  const active = list.filter((t) => t.status === "activa").length;
  return (
    <>
      <PageHeader
        title="Empresas"
        description={list.length ? `${plural(active, "activa", "activas")} de ${list.length}. Los datos de cada una están separados.` : undefined}
      >
        <NewTenantButton host={host} />
      </PageHeader>
      <Card flush>
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
                <Avatar name={t.name} />
                <div className="min-w-0 flex-1 basis-60">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                    {t.name} {t.status === "suspendida" && <Badge tone="danger">Suspendida</Badge>}
                  </p>
                  <a href={`${base}/${t.slug}`} className="text-[13px] font-medium break-all text-brand hover:underline">
                    {host}/{t.slug}
                  </a>
                  <p className="text-[13px] text-muted">{summary(t)}</p>
                </div>
                <TenantActions tenant={{ id: t.id, name: t.name, slug: t.slug, status: t.status }} former={former.get(t.id) ?? []} host={host} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Todavía no hay empresas" action={<NewTenantButton host={host} />}>
            Crea la primera con su administrador. Después entra a ella para conectar su WhatsApp.
          </EmptyState>
        )}
      </Card>
    </>
  );
}
