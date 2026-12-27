"use client";
import { LogIn, LogOut, Pause, Pencil, Play, Plus } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { COUNTRIES } from "@/lib/labels";
import { suggestSlug } from "@/lib/slug";
import { adminLogout, createTenant, enterTenant, setTenantStatus, updateTenant } from "@/server/actions/platform";
import { ActionForm, Checkbox, ConfirmButton, DialogButton, FormActions, Input, Select, useAction } from "./form";
import Link from "./link";
import { Button, cx, IconButton } from "./ui";

export function AdminBar({ name }: { name: string }) {
  const path = usePathname();
  const { run, pending } = useAction();
  const link = (href: string, label: string) => (
    <Link
      href={href}
      aria-current={path === href ? "page" : undefined}
      className={cx("rounded-md px-3 py-2 font-medium", path === href ? "bg-rail-hover text-white" : "text-rail-ink hover:text-white")}
    >
      {label}
    </Link>
  );
  return (
    <header className="bg-rail">
      <div className="mx-auto flex min-h-14 max-w-5xl items-center gap-1 px-4 md:px-6">
        <nav aria-label="Principal" className="-ml-3 flex flex-1 gap-1">
          {link("/admin", "Empresas")}
          {link("/admin/cuenta", "Mi cuenta")}
        </nav>
        <span className="hidden truncate text-rail-ink sm:block">{name}</span>
        <IconButton
          label="Cerrar sesión"
          disabled={pending}
          onClick={() => run(adminLogout)}
          className="text-rail-ink hover:bg-rail-hover hover:text-white"
        >
          <LogOut size={17} />
        </IconButton>
      </div>
    </header>
  );
}

function NewTenantForm({ host }: { host: string }) {
  const [name, setName] = useState("");
  // La dirección se propone a partir del nombre hasta que la persona la cambia.
  const [custom, setCustom] = useState<string | null>(null);
  const slug = custom ?? suggestSlug(name);
  return (
    <ActionForm action={createTenant} className="grid gap-4 sm:grid-cols-2">
      <Input label="Nombre de la empresa" name="name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      <Select label="País" name="country" required defaultValue="" hint="Define la moneda, la hora y el código telefónico.">
        <option value="" disabled>
          Elige un país
        </option>
        {COUNTRIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </Select>
      <Input
        label="Dirección"
        name="slug"
        required
        value={slug}
        onChange={(e) => setCustom(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="none"
        hint={`Entrarán en ${host}/${slug || "nombre-empresa"}`}
        className="sm:col-span-2"
      />
      <h3 className="mt-1 border-t border-line pt-4 font-semibold sm:col-span-2">Administrador de la empresa</h3>
      <Input label="Nombre" name="adminName" required autoComplete="off" />
      <Input label="Correo" name="email" type="email" required autoComplete="off" />
      <Input
        label="Contraseña inicial"
        name="password"
        required
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="none"
        hint="Mínimo 8 caracteres. Queda a la vista para que la copies y se la envíes; podrá cambiarla en su perfil."
        className="sm:col-span-2"
      />
      <Checkbox
        name="demo"
        label="Cargar datos de ejemplo"
        hint="Clientes, ventas y chats ficticios para conocer el CRM. Se borran con un clic en sus ajustes."
        className="sm:col-span-2"
      />
      <div className="sm:col-span-2">
        <FormActions>Crear empresa</FormActions>
      </div>
    </ActionForm>
  );
}

export function NewTenantButton({ host }: { host: string }) {
  return (
    <DialogButton
      variant="primary"
      title="Nueva empresa"
      wide
      label={
        <>
          <Plus size={16} aria-hidden /> Nueva empresa
        </>
      }
    >
      <NewTenantForm host={host} />
    </DialogButton>
  );
}

type Row = { id: string; name: string; slug: string; status: "activa" | "suspendida" };

export function TenantActions({ tenant, former, host }: { tenant: Row; former: string[]; host: string }) {
  const { run, pending } = useAction();
  const { id, name, slug, status } = tenant;
  return (
    <div className="flex items-center gap-1">
      {status === "activa" ? (
        <Button size="sm" disabled={pending} onClick={() => run(() => enterTenant({ id }))}>
          <LogIn size={15} aria-hidden /> Entrar
        </Button>
      ) : (
        <Button size="sm" disabled={pending} onClick={() => run(() => setTenantStatus({ id, status: "activa" }))}>
          <Play size={15} aria-hidden /> Reactivar
        </Button>
      )}
      <DialogButton iconOnly={`Editar ${name}`} label={<Pencil size={16} />} title="Editar empresa">
        <ActionForm action={updateTenant}>
          <input type="hidden" name="id" value={id} />
          <Input label="Nombre" name="name" required defaultValue={name} autoComplete="off" hint="Solo se ve en este panel y al elegir empresa. El de sus cotizaciones se cambia en sus ajustes." />
          <Input
            label="Dirección"
            name="slug"
            required
            defaultValue={slug}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
            hint={
              former.length
                ? `También llevan aquí: ${former.map((s) => `${host}/${s}`).join(", ")}`
                : "Si la cambias, la dirección actual seguirá funcionando."
            }
          />
          <FormActions />
        </ActionForm>
      </DialogButton>
      {status === "activa" && (
        <ConfirmButton
          iconOnly={`Suspender ${name}`}
          label={<Pause size={16} />}
          title={`Suspender ${name}`}
          description="Nadie de su equipo podrá entrar y sus enlaces de cotizaciones dejarán de abrir. Los datos se conservan, los mensajes de WhatsApp se siguen guardando y puedes reactivarla cuando quieras."
          confirm="Suspender"
          action={setTenantStatus.bind(null, { id, status: "suspendida" })}
        />
      )}
    </div>
  );
}
