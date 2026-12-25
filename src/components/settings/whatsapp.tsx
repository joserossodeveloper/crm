"use client";
import { Check, Copy, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import { reprocessEvent } from "@/server/actions/settings";
import { useAction } from "../form";
import { useToast } from "../toast";
import { Button } from "../ui";

/** Valor para copiar y pegar en el panel de Meta. */
export function CopyField({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <label className="block">
      <span className="mb-1 block font-medium">{label}</span>
      <span className="flex gap-2">
        <input readOnly value={value} onFocus={(e) => e.target.select()} className="control bg-sunken font-mono text-[13px]" />
        <Button
          onClick={() =>
            navigator.clipboard?.writeText(value).then(
              () => setCopied(true),
              () => toast("Selecciona el texto y cópialo a mano.", "error"),
            ) ?? toast("Selecciona el texto y cópialo a mano.", "error")
          }
        >
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied ? "Copiado" : "Copiar"}
        </Button>
      </span>
    </label>
  );
}

export function ReprocessButton({ id }: { id: string }) {
  const { run, pending } = useAction();
  return (
    <Button size="sm" disabled={pending} onClick={() => run(() => reprocessEvent({ id }))}>
      <RotateCw size={14} aria-hidden /> {pending ? "Procesando…" : "Reintentar"}
    </Button>
  );
}
