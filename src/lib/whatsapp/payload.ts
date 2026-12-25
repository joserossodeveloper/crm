/** Forma de los avisos que envía Meta (solo los campos que usa el CRM). */
type Media = { id: string; mime_type: string; filename?: string; caption?: string; voice?: boolean };

export type InboundMessage = {
  /** Teléfono; puede faltar si el cliente usa nombre de usuario y oculta su número. */
  from?: string;
  /** Identificador del cliente dentro de esta empresa (BSUID). */
  from_user_id?: string;
  id: string;
  timestamp: string;
  type: string;
  group_id?: string;
  context?: { id?: string; from?: string };
  referral?: { source_url?: string; source_type?: string; headline?: string };
  text?: { body: string };
  image?: Media;
  video?: Media;
  audio?: Media;
  document?: Media;
  sticker?: Media;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  contacts?: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }[];
  button?: { text: string; payload?: string };
  interactive?: {
    type: string;
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string; description?: string };
    nfm_reply?: { name?: string; body?: string; response_json?: string };
  };
  order?: { product_items?: unknown[]; text?: string };
  reaction?: { message_id: string; emoji?: string };
  system?: {
    type?: string;
    body?: string;
    wa_id?: string;
    user_id?: string;
    previous_user_id?: string;
  };
};

export type InboundContact = {
  wa_id?: string;
  user_id?: string;
  profile?: { name?: string; username?: string };
};

export type StatusUpdate = {
  id: string;
  status: string;
  timestamp: string;
  recipient_id?: string;
  recipient_user_id?: string;
  biz_opaque_callback_data?: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
};

export type ChangeValue = {
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: InboundContact[];
  messages?: InboundMessage[];
  statuses?: StatusUpdate[];
  event?: string;
  message_template_id?: number | string;
  message_template_name?: string;
  message_template_language?: string;
  new_category?: string;
  reason?: string | null;
};

export type WebhookPayload = {
  object?: string;
  entry?: { id?: string; changes?: { field?: string; value?: ChangeValue }[] }[];
};

const MEDIA_TYPES = ["image", "video", "audio", "document", "sticker"] as const;

/** Traduce un mensaje de Meta a lo que se guarda en el historial. */
export function readContent(msg: InboundMessage): {
  type: string;
  body: string | null;
  payload: Record<string, unknown> | null;
  media: Media | null;
} {
  const base = { type: msg.type, body: null, payload: null, media: null };
  for (const type of MEDIA_TYPES) {
    const media = msg[type];
    if (msg.type === type && media) {
      return { ...base, type: type === "audio" && media.voice ? "voice" : type, body: media.caption ?? null, media };
    }
  }
  switch (msg.type) {
    case "text":
      return { ...base, body: msg.text?.body ?? "" };
    case "button":
      return { ...base, body: msg.button?.text ?? null, payload: { ...msg.button } };
    case "interactive": {
      const i = msg.interactive;
      const reply = i?.button_reply ?? i?.list_reply;
      return { ...base, body: reply?.title ?? i?.nfm_reply?.body ?? "Respondió un formulario", payload: { ...i } };
    }
    case "location":
      return {
        ...base,
        body: [msg.location?.name, msg.location?.address].filter(Boolean).join(", ") || null,
        payload: { ...msg.location },
      };
    case "contacts":
      return {
        ...base,
        body:
          msg.contacts
            ?.map((c) => [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(" · "))
            .join("\n") || null,
        payload: { contacts: msg.contacts },
      };
    case "order": {
      const n = msg.order?.product_items?.length ?? 0;
      return {
        ...base,
        body: [`${n} ${n === 1 ? "producto" : "productos"}`, msg.order?.text].filter(Boolean).join(" · "),
        payload: { ...msg.order },
      };
    }
    default:
      return { ...base, type: "unsupported" };
  }
}
