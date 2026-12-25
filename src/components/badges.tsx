import { CONTACT_STAGE_LABELS, QUOTE_STATUS_LABELS, type QuoteDisplayStatus } from "@/lib/labels";
import { Badge, type Tone } from "./ui";

const CONTACT_TONES: Record<keyof typeof CONTACT_STAGE_LABELS, Tone> = {
  nuevo: "alert",
  contactado: "info",
  calificado: "warn",
  cliente: "brand",
  inactivo: "neutral",
};
export const ContactStage = ({ stage }: { stage: keyof typeof CONTACT_STAGE_LABELS }) => (
  <Badge tone={CONTACT_TONES[stage]}>{CONTACT_STAGE_LABELS[stage]}</Badge>
);

const QUOTE_TONES: Record<QuoteDisplayStatus, Tone> = {
  borrador: "neutral",
  enviada: "info",
  aceptada: "brand",
  rechazada: "danger",
  vencida: "warn",
};
export const QuoteStatus = ({ status }: { status: QuoteDisplayStatus }) => (
  <Badge tone={QUOTE_TONES[status]}>{QUOTE_STATUS_LABELS[status]}</Badge>
);

export const DealStage = ({ name, kind }: { name: string; kind: "abierta" | "ganada" | "perdida" }) => (
  <Badge tone={kind === "ganada" ? "brand" : kind === "perdida" ? "danger" : "neutral"}>{name}</Badge>
);
