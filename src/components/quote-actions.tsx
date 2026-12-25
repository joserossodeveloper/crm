"use client";
import { Copy, Link2, MessageCircle, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { sendQuote } from "@/server/actions/inbox";
import { duplicateQuote, respondQuote, setQuoteStatus } from "@/server/actions/sales";
import { useAction } from "./form";
import { useToast } from "./toast";
import { Button } from "./ui";

export function QuoteActions({ id, status, url, canSend }: { id: string; status: string; url: string; canSend: boolean }) {
  const { run, pending } = useAction();
  const toast = useToast();
  return (
    <>
      <Button disabled={pending} onClick={() => run(() => duplicateQuote({ id }))}>
        <Copy size={15} aria-hidden /> Duplicar
      </Button>
      {status !== "borrador" && (
        <Button
          onClick={() =>
            navigator.clipboard.writeText(url).then(
              () => toast("Enlace copiado."),
              () => toast("No se pudo copiar el enlace.", "error"),
            )
          }
        >
          <Link2 size={15} aria-hidden /> Copiar enlace
        </Button>
      )}
      <select
        aria-label="Estado de la cotización"
        className="control w-auto"
        value={status}
        disabled={pending}
        onChange={(e) => run(() => setQuoteStatus({ id, status: e.target.value as "borrador" }))}
      >
        <option value="borrador">Borrador</option>
        <option value="enviada">Enviada</option>
        <option value="aceptada">Aceptada</option>
        <option value="rechazada">Rechazada</option>
      </select>
      {canSend && (
        <Button variant="primary" disabled={pending} onClick={() => run(() => sendQuote({ quoteId: id }))}>
          <MessageCircle size={16} aria-hidden /> Enviar por WhatsApp
        </Button>
      )}
    </>
  );
}

export function PrintButton() {
  return (
    <Button onClick={() => window.print()}>
      <Printer size={15} aria-hidden /> Imprimir o guardar PDF
    </Button>
  );
}

export function QuoteResponse({ token }: { token: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = (accept: boolean) =>
    start(async () => {
      const res = await respondQuote(token, accept).catch(() => ({ ok: false, error: "No hay conexión. Inténtalo de nuevo." }));
      if (res.ok) router.refresh();
      else setError(res.error ?? "No se pudo guardar tu respuesta.");
      setConfirming(null);
    });
  return (
    <div className="no-print card sticky bottom-3 mt-4 flex flex-wrap items-center justify-between gap-3 p-4 shadow-pop">
      {error ? (
        <p role="alert" className="font-medium text-danger">
          {error}
        </p>
      ) : (
        <p className="font-medium">
          {confirming === null ? "¿Quieres seguir adelante?" : confirming ? "¿Confirmas que aceptas esta cotización?" : "¿Confirmas que no te interesa?"}
        </p>
      )}
      <div className="flex gap-2">
        {confirming === null ? (
          <>
            <Button onClick={() => setConfirming(false)}>No me interesa</Button>
            <Button variant="primary" onClick={() => setConfirming(true)}>
              Aceptar cotización
            </Button>
          </>
        ) : (
          <>
            <Button disabled={pending} onClick={() => setConfirming(null)}>
              Volver
            </Button>
            <Button variant={confirming ? "primary" : "danger"} disabled={pending} onClick={() => answer(confirming)}>
              {confirming ? "Sí, acepto" : "Sí, rechazar"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
