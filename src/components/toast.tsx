"use client";
import { X } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { cx } from "./ui";

type Toast = { id: number; text: string; tone: "ok" | "error" };
const Context = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const next = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback((id: number) => setList((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (text: string, tone: Toast["tone"] = "ok") => {
      const id = ++next.current;
      setList((l) => [...l.slice(-2), { id, text, tone }]);
      setTimeout(() => close(id), tone === "error" ? 8000 : 4000);
    },
    [close],
  );
  // Como "popover" queda por encima de las ventanas abiertas; se reabre para pasar al frente.
  useEffect(() => {
    const el = box.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (list.length) el.showPopover();
  }, [list]);
  return (
    <Context.Provider value={show}>
      {children}
      <div
        ref={box}
        popover="manual"
        role="status"
        aria-live="polite"
        className="no-print pointer-events-none fixed inset-x-3 top-3 bottom-auto z-50 m-0 flex w-auto flex-col items-center gap-2 overflow-visible bg-transparent md:top-auto md:right-auto md:bottom-6 md:left-62 md:items-start"
      >
        {list.map((t) => (
          <div
            key={t.id}
            className={cx(
              "pointer-events-auto flex max-w-md items-start gap-3 rounded-md px-4 py-3 text-white shadow-pop",
              t.tone === "error" ? "bg-danger" : "bg-rail",
            )}
          >
            <span>{t.text}</span>
            <button type="button" aria-label="Cerrar aviso" onClick={() => close(t.id)} className="mt-0.5 opacity-80 hover:opacity-100">
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}
