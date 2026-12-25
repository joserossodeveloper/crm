import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { ActionForm, ConfirmButton, DialogButton, FormActions, Input, Textarea } from "@/components/form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { deleteQuickReply, saveQuickReply } from "@/server/actions/settings";
import { requireUser } from "@/server/auth";
import { getQuickReplies } from "@/server/queries/inbox";

export const metadata: Metadata = { title: "Respuestas rápidas" };

const ReplyForm = ({ reply }: { reply?: { id: string; shortcut: string; body: string } }) => (
  <ActionForm action={saveQuickReply}>
    <input type="hidden" name="id" value={reply?.id ?? ""} />
    <Input label="Atajo" name="shortcut" required defaultValue={reply?.shortcut} hint="Una palabra corta. En el chat escribe / y el atajo para usarla." />
    <Textarea label="Respuesta" name="body" required rows={5} defaultValue={reply?.body} />
    <FormActions />
  </ActionForm>
);

export default async function QuickRepliesPage() {
  await requireUser();
  const replies = await getQuickReplies();
  const create = (
    <DialogButton variant="primary" title="Nueva respuesta rápida" label={<><Plus size={16} aria-hidden /> Nueva respuesta</>}>
      <ReplyForm />
    </DialogButton>
  );
  return (
    <>
      <PageHeader title="Respuestas rápidas" description="Textos que tu equipo usa a diario. En el chat, escribe / para insertarlos.">
        {create}
      </PageHeader>
      <Card flush>
        {replies.length ? (
          <ul className="divide-y divide-line">
            {replies.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">/{r.shortcut}</p>
                  <p className="line-clamp-3 break-words whitespace-pre-wrap text-soft">{r.body}</p>
                </div>
                <DialogButton iconOnly={`Editar /${r.shortcut}`} label={<Pencil size={16} />} title="Editar respuesta rápida">
                  <ReplyForm reply={r} />
                </DialogButton>
                <ConfirmButton
                  iconOnly={`Borrar /${r.shortcut}`}
                  label={<Trash2 size={16} />}
                  title="Borrar respuesta rápida"
                  description={`Se borrará /${r.shortcut} para todo el equipo.`}
                  confirm="Borrar"
                  action={deleteQuickReply.bind(null, { id: r.id })}
                />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No hay respuestas rápidas" action={create}>
            Guarda precios, horarios o formas de pago para no escribirlos cada vez.
          </EmptyState>
        )}
      </Card>
    </>
  );
}
