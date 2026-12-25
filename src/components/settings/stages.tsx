"use client";
import { ArrowDown, ArrowUp } from "lucide-react";
import { moveStage } from "@/server/actions/settings";
import { useAction } from "../form";
import { IconButton } from "../ui";

export function MoveStage({ id, name, first, last }: { id: string; name: string; first: boolean; last: boolean }) {
  const { run, pending } = useAction();
  const move = (direction: 1 | -1) => run(() => moveStage({ id, direction }));
  return (
    <span className="flex">
      <IconButton label={`Subir ${name}`} disabled={first || pending} onClick={() => move(-1)}>
        <ArrowUp size={16} />
      </IconButton>
      <IconButton label={`Bajar ${name}`} disabled={last || pending} onClick={() => move(1)}>
        <ArrowDown size={16} />
      </IconButton>
    </span>
  );
}
