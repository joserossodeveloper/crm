"use client";
import { Button } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-20 text-center">
      <h1 className="text-xl font-bold">No se pudo cargar esta pantalla</h1>
      <p className="max-w-[46ch] text-muted">Puede ser un corte momentáneo con la base de datos. Tus datos no se han perdido.</p>
      <Button variant="primary" onClick={reset}>
        Volver a intentar
      </Button>
    </div>
  );
}
