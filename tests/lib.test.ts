import { describe, expect, it } from "vitest";
import { decrypt, encrypt, hashPassword, verifyPassword } from "@/lib/crypto";
import { dayLabel, fromLocalInput, initials, isoDay, money, toLocalInput } from "@/lib/format";
import { normalizePhone, phoneFromWaId, phoneKey } from "@/lib/phone";
import { checkMedia, insideBusinessHours, isOptOut, windowOpen } from "@/lib/whatsapp/rules";
import { sign, validSignature } from "@/lib/whatsapp/signature";
import { renderTemplate, templateComponents, templateFields, unsupportedReason } from "@/lib/whatsapp/templates";

describe("teléfonos", () => {
  it("entiende números escritos a mano según el país", () => {
    expect(normalizePhone("55 1234 5678", "MX")).toBe("+525512345678");
    expect(normalizePhone("300 123 4567", "CO")).toBe("+573001234567");
    expect(normalizePhone("0414-1234567", "VE")).toBe("+584141234567");
    expect(normalizePhone("+34 612 345 678", "MX")).toBe("+34612345678");
    expect(normalizePhone("0034612345678", "MX")).toBe("+34612345678");
    expect(normalizePhone("+52 1 55 1234 5678", "MX")).toBe("+525512345678");
    expect(normalizePhone("5215512345678", "CO")).toBe("+525512345678");
    expect(normalizePhone("525512345678", "MX")).toBe("+525512345678");
    expect(normalizePhone("573001234567", "CO")).toBe("+573001234567");
    expect(normalizePhone("+54 9 11 2345 6789", "AR")).toBe("+5491123456789");
    expect(normalizePhone("123", "MX")).toBeNull();
    expect(normalizePhone("", "MX")).toBeNull();
  });

  it("reconoce el mismo número aunque WhatsApp lo escriba distinto", () => {
    expect(phoneKey("+525512345678")).toBe(phoneKey("5215512345678"));
    expect(phoneKey("+541123456789")).toBe(phoneKey("5491123456789"));
    expect(phoneKey("+5511987654321")).toBe(phoneKey("551187654321"));
    expect(phoneKey("+573001234567")).not.toBe(phoneKey("+573001234568"));
    expect(phoneFromWaId("5215512345678")).toBe("+525512345678");
  });
});

describe("fechas y dinero", () => {
  it("convierte la hora local de la empresa sin importar la del servidor", () => {
    expect(fromLocalInput("2026-12-25T09:30", "America/Bogota").toISOString()).toBe("2026-12-25T14:30:00.000Z");
    expect(toLocalInput("2026-12-25T14:30:00Z", "America/Bogota")).toBe("2026-12-25T09:30");
    // Cambio de horario en Madrid: antes y después del último domingo de marzo.
    expect(fromLocalInput("2026-03-28T10:00", "Europe/Madrid").toISOString()).toBe("2026-03-28T09:00:00.000Z");
    expect(fromLocalInput("2026-03-30T10:00", "Europe/Madrid").toISOString()).toBe("2026-03-30T08:00:00.000Z");
  });

  it("usa el día de la empresa, no el de UTC", () => {
    const lateNight = new Date("2026-12-26T02:00:00Z");
    expect(isoDay(lateNight, "America/Mexico_City")).toBe("2026-12-25");
    expect(dayLabel(lateNight, "America/Mexico_City", new Date("2026-12-25T20:00:00Z"))).toBe("Hoy");
  });

  it("escribe el dinero con el formato del país", () => {
    expect(money(1234.5, { currency: "MXN", country: "MX" })).toBe("$1,234.50");
    expect(money(1234567, { currency: "COP", country: "CO" }).replace(/\s/g, " ")).toBe("$ 1.234.567");
  });

  it("saca iniciales", () => {
    expect(initials("Ana María Pérez")).toBe("AP");
    expect(initials("@pedro_99")).toBe("P");
    expect(initials("😀")).toBe("?");
  });
});

describe("seguridad", () => {
  it("cifra y descifra los tokens, y rechaza valores alterados", () => {
    const secret = encrypt("EAAG-token");
    expect(secret).not.toContain("EAAG");
    expect(decrypt(secret)).toBe("EAAG-token");
    expect(decrypt(`${secret.slice(0, -4)}AAAA`)).toBeNull();
    expect(decrypt(null)).toBeNull();
  });

  it("guarda contraseñas sin poder leerlas", async () => {
    const hash = await hashPassword("mi clave secreta");
    expect(await verifyPassword("mi clave secreta", hash)).toBe(true);
    expect(await verifyPassword("otra clave", hash)).toBe(false);
  });

  it("solo acepta avisos firmados por Meta", () => {
    const body = JSON.stringify({ hola: "ñandú" });
    expect(validSignature(body, sign(body, "secreto"), "secreto")).toBe(true);
    expect(validSignature(`${body} `, sign(body, "secreto"), "secreto")).toBe(false);
    expect(validSignature(body, sign(body, "otro"), "secreto")).toBe(false);
    expect(validSignature(body, null, "secreto")).toBe(false);
    expect(validSignature(body, "sha256=zz", "secreto")).toBe(false);
    expect(validSignature(body, sign(body, ""), "")).toBe(false);
  });
});

describe("reglas de WhatsApp", () => {
  const now = new Date("2026-12-25T15:00:00Z");

  it("calcula la ventana de 24 horas", () => {
    expect(windowOpen(new Date("2026-12-24T15:01:00Z"), now)).toBe(true);
    expect(windowOpen(new Date("2026-12-24T15:00:00Z"), now)).toBe(false);
    expect(windowOpen(null, now)).toBe(false);
  });

  it("respeta el horario de atención en la zona de la empresa", () => {
    const hours = { "5": { from: "09:00", to: "18:00" }, "6": null };
    expect(insideBusinessHours(hours, "America/Bogota", now)).toBe(true); // viernes 10:00
    expect(insideBusinessHours(hours, "America/Bogota", new Date("2026-12-25T23:00:00Z"))).toBe(false); // 18:00
    expect(insideBusinessHours(hours, "America/Bogota", new Date("2026-12-26T15:00:00Z"))).toBe(false); // sábado
    expect(insideBusinessHours(null, "America/Bogota", now)).toBe(true);
  });

  it("detecta cuando piden la baja, sin confundirse", () => {
    expect(isOptOut("BAJA")).toBe(true);
    expect(isOptOut("  Stop. ")).toBe(true);
    expect(isOptOut("Cancelar suscripción")).toBe(true);
    expect(isOptOut("¿Hay planta baja disponible?")).toBe(false);
    expect(isOptOut(null)).toBe(false);
  });

  it("valida formato y tamaño de los archivos", () => {
    expect(checkMedia("image/jpeg", 1000)).toEqual({ type: "image" });
    expect(checkMedia("audio/ogg; codecs=opus", 1000)).toEqual({ type: "audio" });
    expect(checkMedia("image/jpeg", 6 * 1024 * 1024)).toHaveProperty("error");
    expect(checkMedia("application/x-msdownload", 10)).toHaveProperty("error");
  });
});

describe("plantillas", () => {
  const positional = {
    parameterFormat: "POSITIONAL",
    components: [
      { type: "HEADER", format: "TEXT", text: "Pedido {{1}}" },
      { type: "BODY", text: "Hola {{1}}, tu total es {{2}}. ¡Gracias, {{1}}!", example: { body_text: [["Ana", "$100"]] } },
      { type: "FOOTER", text: "Responde BAJA para no recibir más" },
      { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ok" }, { type: "URL", text: "Ver", url: "https://x.co/{{1}}" }] },
    ],
  };
  const values = { "header.1": "A-7", "body.1": "Luis", "body.2": "$250", "button.1.1": "a7" };

  it("encuentra las variables una sola vez y trae sus ejemplos", () => {
    expect(templateFields(positional).map((f) => f.key)).toEqual(["header.1", "body.1", "body.2", "button.1.1"]);
    expect(templateFields(positional)[1]?.example).toBe("Ana");
  });

  it("arma la vista previa y los datos para la API", () => {
    expect(renderTemplate(positional, values)).toBe(
      "Pedido A-7\n\nHola Luis, tu total es $250. ¡Gracias, Luis!\n\nResponde BAJA para no recibir más",
    );
    expect(templateComponents(positional, values)).toEqual([
      { type: "header", parameters: [{ type: "text", text: "A-7" }] },
      { type: "body", parameters: [{ type: "text", text: "Luis" }, { type: "text", text: "$250" }] },
      { type: "button", sub_type: "url", index: "1", parameters: [{ type: "text", text: "a7" }] },
    ]);
  });

  it("manda los nombres cuando la plantilla usa variables con nombre", () => {
    const named = { parameterFormat: "NAMED", components: [{ type: "BODY", text: "Hola {{cliente}}" }] };
    expect(templateComponents(named, { "body.cliente": "Eva" })).toEqual([
      { type: "body", parameters: [{ type: "text", parameter_name: "cliente", text: "Eva" }] },
    ]);
  });

  it("avisa de las plantillas que no puede enviar", () => {
    expect(unsupportedReason(positional)).toBeNull();
    expect(unsupportedReason({ parameterFormat: "POSITIONAL", components: [{ type: "HEADER", format: "IMAGE" }] })).toBeTruthy();
  });
});
