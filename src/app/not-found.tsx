import { LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-bold">No encontramos esta página</h1>
      <p className="max-w-[46ch] text-muted">Puede que alguien haya borrado el registro o que el enlace esté incompleto.</p>
      <LinkButton href="/" variant="primary">
        Ir al inicio
      </LinkButton>
    </main>
  );
}
