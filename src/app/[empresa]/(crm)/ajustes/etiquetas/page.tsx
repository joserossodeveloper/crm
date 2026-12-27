import { asc, count, eq } from "drizzle-orm";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "@/components/link";
import { ActionForm, ConfirmButton, DialogButton, FormActions, Input } from "@/components/form";
import { Card, EmptyState, PageHeader, TagChip, tagColor } from "@/components/ui";
import { db } from "@/db";
import { contactTags, type Tag, tags } from "@/db/schema";
import { TAG_COLORS } from "@/lib/labels";
import { deleteTag, saveTag } from "@/server/actions/settings";
import { requireUser } from "@/server/auth";
import { scoped } from "@/server/tenants";

export const metadata: Metadata = { title: "Etiquetas" };

const COLOR_NAMES = { gris: "Gris", verde: "Verde", azul: "Azul", ambar: "Ámbar", rojo: "Rojo", violeta: "Violeta", rosa: "Rosa" } as const;

const TagForm = ({ tag }: { tag?: Tag }) => (
  <ActionForm action={saveTag}>
    <input type="hidden" name="id" value={tag?.id ?? ""} />
    <Input label="Nombre" name="name" required maxLength={40} defaultValue={tag?.name} />
    <fieldset>
      <legend className="mb-2 font-medium">Color</legend>
      <div className="flex flex-wrap gap-2">
        {TAG_COLORS.map((c) => (
          <label key={c} className="flex min-h-9 items-center gap-2 rounded-md border border-line px-3 has-checked:border-brand has-checked:bg-brand-soft">
            <input type="radio" name="color" value={c} defaultChecked={(tag?.color ?? "gris") === c} className="accent-brand" />
            <span aria-hidden className="size-2.5 rounded-full" style={{ background: tagColor(c) }} />
            {COLOR_NAMES[c]}
          </label>
        ))}
      </div>
    </fieldset>
    <FormActions />
  </ActionForm>
);

const listTags = scoped(async () =>
  db
    .select({ id: tags.id, name: tags.name, color: tags.color, createdAt: tags.createdAt, used: count(contactTags.contactId) })
    .from(tags)
    .leftJoin(contactTags, eq(contactTags.tagId, tags.id))
    .groupBy(tags.id)
    .orderBy(asc(tags.name)),
);

export default async function TagsPage() {
  const user = await requireUser();
  const list = await listTags();
  const create = (
    <DialogButton variant="primary" title="Nueva etiqueta" label={<><Plus size={16} aria-hidden /> Nueva etiqueta</>}>
      <TagForm />
    </DialogButton>
  );
  return (
    <>
      <PageHeader title="Etiquetas" description="Agrupa a tus contactos para encontrarlos y exportarlos fácilmente.">
        {create}
      </PageHeader>
      <Card flush>
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((t) => (
              <li key={t.id} className="flex min-h-13 items-center gap-3 py-1.5 pr-2 pl-4">
                <span className="min-w-0 flex-1">
                  <TagChip name={t.name} color={t.color} />
                </span>
                <Link href={`/contactos?etiqueta=${t.id}`} className="num text-[13px] text-muted hover:underline">
                  {t.used} {t.used === 1 ? "contacto" : "contactos"}
                </Link>
                <DialogButton iconOnly={`Editar ${t.name}`} label={<Pencil size={16} />} title="Editar etiqueta">
                  <TagForm tag={t} />
                </DialogButton>
                {user.role === "admin" && (
                  <ConfirmButton
                    iconOnly={`Borrar ${t.name}`}
                    label={<Trash2 size={16} />}
                    title="Borrar etiqueta"
                    description={`Se quitará “${t.name}” de ${t.used === 1 ? "1 contacto" : `${t.used} contactos`}. Los contactos no se borran.`}
                    confirm="Borrar etiqueta"
                    action={deleteTag.bind(null, { id: t.id })}
                  />
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No hay etiquetas" action={create} />
        )}
      </Card>
    </>
  );
}
