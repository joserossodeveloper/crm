"use client";
import { type ReactNode, useState } from "react";
import { type LoginChoices, login } from "@/server/actions/auth";
import { ActionForm, Input, SubmitButton } from "./form";
import Link from "./link";

/** Tarjeta centrada de las pantallas de acceso. */
export function EntryCard({ title, description, children }: { title: string; description: ReactNode; children?: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-rail p-4">
      <div className="w-full max-w-sm rounded-card bg-surface p-6 shadow-pop">
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        <p className="mt-1 text-muted">{description}</p>
        {children && <div className="mt-5">{children}</div>}
      </div>
    </main>
  );
}

export const Credentials = ({ children = "Entrar" }: { children?: ReactNode }) => (
  <>
    <Input label="Correo" name="email" type="email" autoComplete="username" autoFocus required />
    <Input label="Contraseña" name="password" type="password" autoComplete="current-password" required />
    <SubmitButton className="w-full">{children}</SubmitButton>
  </>
);

/** Entrada general: si la persona trabaja en varias empresas, elige a cuál ir. */
export function GeneralEntry() {
  const [choices, setChoices] = useState<LoginChoices["choices"]>([]);
  if (!choices.length) {
    return (
      <EntryCard title="Entra al CRM" description="Usa el correo y la contraseña que te dio tu empresa.">
        <ActionForm action={login} onDone={(data) => setChoices((data as LoginChoices | undefined)?.choices ?? [])}>
          <Credentials />
        </ActionForm>
      </EntryCard>
    );
  }
  return (
    <EntryCard title="¿A qué empresa quieres entrar?" description="Tu correo tiene acceso a varias. Puedes tenerlas abiertas a la vez en pestañas distintas.">
      <ul className="space-y-2">
        {choices.map((c) => (
          <li key={c.slug}>
            <Link href={`/${c.slug}`} className="flex min-h-11 items-center rounded-md border border-line-strong px-3.5 font-semibold hover:bg-sunken">
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </EntryCard>
  );
}
