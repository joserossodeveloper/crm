"use client";
import { MessageCircle } from "lucide-react";
import type { ComponentProps } from "react";
import { startConversation } from "@/server/actions/inbox";
import { useAction } from "./form";
import { Button } from "./ui";

export function StartChat({ contactId, children = "Escribir por WhatsApp", ...props }: { contactId: string } & ComponentProps<typeof Button>) {
  const { run, pending } = useAction();
  return (
    <Button variant="primary" disabled={pending} onClick={() => run(() => startConversation({ contactId }))} {...props}>
      <MessageCircle size={16} aria-hidden /> {children}
    </Button>
  );
}
