import type { TemplateComponent } from "@/db/schema";
import { explainError, WhatsAppError } from "./errors";

export type WhatsAppConfig = {
  phoneNumberId: string;
  wabaId: string | null;
  accessToken: string;
  apiVersion: string;
};

/** Destinatario: por teléfono o, si el cliente oculta su número, por su BSUID. */
export type Recipient = { to: string } | { recipient: string };

export type RemoteTemplate = {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  parameter_format?: string;
  rejected_reason?: string;
  components: TemplateComponent[];
};

const BASE = () => process.env.WHATSAPP_GRAPH_URL ?? "https://graph.facebook.com";
const TIMEOUT_MS = 20_000;

export class WhatsAppClient {
  constructor(private config: WhatsAppConfig) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = path.startsWith("http") ? path : `${BASE()}/${this.config.apiVersion}/${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${this.config.accessToken}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch {
      throw new WhatsAppError("No se pudo conectar con WhatsApp. Revisa la conexión e inténtalo de nuevo.", undefined, true);
    }
    const body = (await res.json().catch(() => null)) as { error?: { code?: number; message?: string } } | null;
    if (!res.ok || body?.error) {
      const code = body?.error?.code;
      throw new WhatsAppError(explainError(body?.error), code, res.status >= 500 || res.status === 429);
    }
    return body as T;
  }

  private json<T>(path: string, payload: unknown) {
    return this.request<T>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  /** Envía un mensaje y devuelve su identificador (wamid). */
  async send(to: Recipient, content: { type: string } & Record<string, unknown>, options: { replyTo?: string; trackingId?: string } = {}) {
    const res = await this.json<{
      messages?: { id: string }[];
      contacts?: { wa_id?: string; user_id?: string }[];
    }>(`${this.config.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...to,
      ...(options.replyTo && { context: { message_id: options.replyTo } }),
      ...(options.trackingId && { biz_opaque_callback_data: options.trackingId }),
      ...content,
    });
    const id = res.messages?.[0]?.id;
    if (!id) throw new WhatsAppError("WhatsApp no confirmó el envío del mensaje.");
    return { id, waId: res.contacts?.[0]?.wa_id, userId: res.contacts?.[0]?.user_id };
  }

  markRead(messageId: string) {
    return this.json(`${this.config.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
    });
  }

  async uploadMedia(file: Blob, filename: string): Promise<string> {
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("type", file.type);
    form.set("file", file, filename);
    const res = await this.request<{ id: string }>(`${this.config.phoneNumberId}/media`, { method: "POST", body: form });
    return res.id;
  }

  /** Descarga un archivo recibido. La URL que entrega Meta dura 5 minutos, por eso se pide cada vez. */
  async downloadMedia(mediaId: string): Promise<{ data: Buffer; mime: string }> {
    const info = await this.request<{ url: string; mime_type: string }>(
      `${mediaId}?phone_number_id=${encodeURIComponent(this.config.phoneNumberId)}`,
    );
    const res = await fetch(info.url, {
      headers: { Authorization: `Bearer ${this.config.accessToken}`, "User-Agent": "crm/1.0" },
      signal: AbortSignal.timeout(60_000),
      cache: "no-store",
    }).catch(() => null);
    if (!res?.ok) throw new WhatsAppError("No se pudo descargar el archivo de WhatsApp.", undefined, true);
    return { data: Buffer.from(await res.arrayBuffer()), mime: info.mime_type };
  }

  phoneInfo() {
    return this.request<{ id: string; display_phone_number: string; verified_name?: string; quality_rating?: string }>(
      `${this.config.phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating`,
    );
  }

  /** Alta del número en la API de la nube. El PIN queda como verificación en dos pasos del número. */
  register(pin: string) {
    return this.json<{ success: boolean }>(`${this.config.phoneNumberId}/register`, { messaging_product: "whatsapp", pin });
  }

  private get waba() {
    if (!this.config.wabaId) throw new WhatsAppError("Falta el identificador de la cuenta de WhatsApp Business (WABA ID).");
    return this.config.wabaId;
  }

  /** Números que pertenecen a la cuenta: sirve para confirmar que el WABA ID corresponde al número. */
  async phoneNumberIds(): Promise<string[]> {
    const res = await this.request<{ data: { id: string }[] }>(`${this.waba}/phone_numbers?fields=id&limit=100`);
    return res.data.map((p) => p.id);
  }

  /** Sin esta suscripción, Meta verifica el webhook pero nunca entrega los mensajes. */
  subscribeApp() {
    return this.json<{ success: boolean }>(`${this.waba}/subscribed_apps`, {});
  }

  async templates(): Promise<RemoteTemplate[]> {
    const all: RemoteTemplate[] = [];
    const fields = "id,name,language,category,status,parameter_format,rejected_reason,components";
    let after: string | undefined;
    for (let page = 0; page < 20; page++) {
      const res = await this.request<{
        data: RemoteTemplate[];
        paging?: { next?: string; cursors?: { after?: string } };
      }>(`${this.waba}/message_templates?fields=${fields}&limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`);
      all.push(...res.data);
      after = res.paging?.next ? res.paging.cursors?.after : undefined;
      if (!after) break;
    }
    return all;
  }

  createTemplate(template: { name: string; language: string; category: string; components: TemplateComponent[] }) {
    return this.json<{ id: string; status: string; category: string }>(`${this.waba}/message_templates`, template);
  }
}
