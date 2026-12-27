import { asc, desc } from "drizzle-orm";
import { Pencil, Plus } from "lucide-react";
import type { Metadata } from "next";
import { ActionForm, Checkbox, DialogButton, FormActions, Input, Select } from "@/components/form";
import { Avatar, Badge, Card, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { type User, users } from "@/db/schema";
import { timeAgo } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/labels";
import { saveUser } from "@/server/actions/settings";
import { requireAdmin } from "@/server/auth";
import { scoped } from "@/server/tenants";

export const metadata: Metadata = { title: "Equipo" };

type Member = Pick<User, "id" | "name" | "email" | "role" | "active">;

const UserForm = ({ user, me }: { user?: Member; me?: boolean }) => (
  <ActionForm action={saveUser}>
    <input type="hidden" name="id" value={user?.id ?? ""} />
    <Input label="Nombre" name="name" required defaultValue={user?.name} autoComplete="off" />
    <Input label="Correo" name="email" type="email" required defaultValue={user?.email} autoComplete="off" />
    {me ? (
      <>
        <input type="hidden" name="role" value="admin" />
        <input type="hidden" name="active" value="true" />
      </>
    ) : (
      <Select label="Rol" name="role" defaultValue={user?.role ?? "vendedor"} hint="Los administradores además cambian los ajustes, borran registros y gestionan el equipo.">
        <option value="vendedor">Vendedor</option>
        <option value="admin">Administrador</option>
      </Select>
    )}
    <Input
      label={user ? "Nueva contraseña" : "Contraseña inicial"}
      name="password"
      type="password"
      required={!user}
      autoComplete="new-password"
      hint={user ? "Déjala vacía para no cambiarla." : "Mínimo 8 caracteres. La persona puede cambiarla en su perfil."}
    />
    {user && !me && <Checkbox name="active" defaultChecked={user.active} label="Puede entrar al CRM" hint="Si lo desactivas, su sesión se cierra y sus registros se conservan." />}
    <FormActions />
  </ActionForm>
);

const listTeam = scoped(async () =>
  db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role, active: users.active, isSupport: users.isSupport, lastLoginAt: users.lastLoginAt })
    .from(users)
    .orderBy(asc(users.isSupport), desc(users.active), asc(users.name)),
);

export default async function TeamPage() {
  const me = await requireAdmin();
  const team = await listTeam();
  return (
    <>
      <PageHeader title="Equipo" description="Las personas que pueden entrar al CRM.">
        <DialogButton variant="primary" title="Agregar persona" label={<><Plus size={16} aria-hidden /> Agregar persona</>}>
          <UserForm />
        </DialogButton>
      </PageHeader>
      <Card flush>
        <ul className="divide-y divide-line">
          {team.map((u) => (
            <li key={u.id} className="flex items-center gap-3 py-3 pr-2 pl-4">
              <Avatar name={u.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">
                  {u.name} {u.id === me.id && <span className="font-normal text-muted">(tú)</span>}
                </p>
                <p className="truncate text-[13px] text-muted">
                  {u.isSupport ? "Quien administra esta plataforma" : u.email} · {u.lastLoginAt ? `entró ${timeAgo(u.lastLoginAt)}` : "no ha entrado"}
                </p>
              </div>
              {u.isSupport ? (
                <Badge>Soporte</Badge>
              ) : (
                <>
                  <Badge tone={!u.active ? "danger" : u.role === "admin" ? "brand" : "neutral"}>{u.active ? ROLE_LABELS[u.role] : "Sin acceso"}</Badge>
                  <DialogButton iconOnly={`Editar a ${u.name}`} label={<Pencil size={16} />} title="Editar persona">
                    <UserForm user={u} me={u.id === me.id} />
                  </DialogButton>
                </>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
