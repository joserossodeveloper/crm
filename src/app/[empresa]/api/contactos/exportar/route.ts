import { NextResponse } from "next/server";
import { formatDate, isoDay } from "@/lib/format";
import { CONTACT_STAGE_LABELS } from "@/lib/labels";
import { currentUser } from "@/server/auth";
import { tenantUrl } from "@/server/url";
import { exportContacts } from "@/server/queries/crm";
import { loadSettings } from "@/server/settings";
import { tenantRoute } from "@/server/tenants";

/** Protege contra fórmulas: Excel ejecuta las celdas que empiezan con = + - @. */
const cell = (value: unknown) => {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^\+?\d[\d\s-]*$/.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const GET = tenantRoute(async (req) => {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(await tenantUrl("/entrar"));
  if (user.role !== "admin") return new NextResponse("Solo un administrador puede exportar contactos.", { status: 403 });
  const p = req.nextUrl.searchParams;
  const get = (key: string) => p.get(key) ?? undefined;
  const { timezone } = await loadSettings();
  const rows = await exportContacts({ q: get("q"), etapa: get("etapa"), etiqueta: get("etiqueta"), responsable: get("responsable") });
  const lines = [
    ["Nombre", "Teléfono", "Usuario de WhatsApp", "Correo", "Empresa", "Cargo", "Etapa", "Origen", "Ciudad", "Etiquetas", "Responsable", "Acepta promociones", "Notas", "Creado"],
    ...rows.map((r) => [
      r.name, r.phone, r.username, r.email, r.company, r.position, CONTACT_STAGE_LABELS[r.stage], r.source, r.city, r.tags,
      r.owner, r.optIn ? "Sí" : "No", r.notes, formatDate(r.createdAt, timezone),
    ]),
  ];
  // La marca inicial (BOM) hace que Excel muestre bien los acentos.
  return new NextResponse(`\uFEFF${lines.map((l) => l.map(cell).join(",")).join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contactos-${isoDay(new Date(), timezone)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
