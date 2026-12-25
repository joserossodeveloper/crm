import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import * as t from "@/db/schema";
import { randomToken } from "@/lib/crypto";
import { addDays, fromLocalInput, isoDay } from "@/lib/format";
import { phoneKey } from "@/lib/phone";
import { quoteTotals } from "@/lib/quotes";
import { preview } from "@/lib/whatsapp/rules";
import { ensureStages, loadSettings } from "./settings";

/** Factor aproximado para que los precios de ejemplo se vean normales en cada moneda. */
const SCALE: Record<string, number> = {
  MXN: 18, COP: 4000, ARS: 1400, CLP: 950, PEN: 3.7, GTQ: 7.7, HNL: 25, NIO: 37, CRC: 510, DOP: 60, UYU: 40,
  PYG: 7500, BOB: 7, VES: 100, CUP: 120, BRL: 5.5,
};

/**
 * Datos ficticios de un negocio que vende y mantiene cafeteras.
 * Los teléfonos usan el rango 555-01XX, reservado para ficción: nunca pertenecen a alguien real.
 */
export async function loadDemoData(adminId: string) {
  await ensureStages();
  const s = await loadSettings();
  const scale = SCALE[s.currency] ?? 1;
  const price = (usd: number) => {
    const raw = usd * scale;
    const step = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
    return Math.round(raw / step) * step;
  };
  const now = Date.now();
  const ago = (days: number, hours = 0) => new Date(now - (days * 24 + hours) * 3_600_000);
  const today = isoDay(new Date(), s.timezone);
  const at = (dayOffset: number, time: string) => fromLocalInput(`${addDays(today, dayOffset)}T${time}`, s.timezone);

  await db.transaction(async (tx) => {
    const stages = await tx.select().from(t.pipelineStages).orderBy(asc(t.pipelineStages.position));
    const open = stages.filter((x) => x.kind === "abierta");
    const won = stages.find((x) => x.kind === "ganada")!;
    const lost = stages.find((x) => x.kind === "perdida")!;
    const stage = (i: number) => open[Math.min(i, open.length - 1)]!.id;

    await tx
      .insert(t.tags)
      .values([
        { name: "Mayorista", color: "azul" },
        { name: "Cafetería", color: "verde" },
        { name: "Restaurante", color: "ambar" },
        { name: "Oficina", color: "violeta" },
        { name: "Urgente", color: "rojo" },
      ])
      .onConflictDoNothing();
    const tagId = new Map((await tx.select().from(t.tags)).map((x) => [x.name, x.id]));

    const base = { ownerId: adminId, isDemo: true };
    const companies = await tx
      .insert(t.companies)
      .values([
        { ...base, name: "Café La Esquina", industry: "Cafeterías", city: "Centro", website: "https://example.com" },
        { ...base, name: "Hotel Mirador del Valle", industry: "Hotelería", city: "Zona norte" },
        { ...base, name: "Restaurante Doña Berta", industry: "Restaurantes", city: "Centro" },
        { ...base, name: "Coworking Andamio", industry: "Oficinas", city: "Zona sur" },
        { ...base, name: "Panadería El Trigal", industry: "Panaderías", city: "Zona este" },
      ])
      .returning();
    const company = (name: string) => companies.find((c) => c.name === name)!.id;

    type Row = [string, string | null, string | null, (typeof t.CONTACT_STAGES)[number], string, string[], number];
    const people: Row[] = [
      ["Mariana Ochoa", "Café La Esquina", "Dueña", "calificado", "WhatsApp", ["Cafetería"], 21],
      ["Julián Restrepo", "Hotel Mirador del Valle", "Jefe de compras", "calificado", "Referido", ["Mayorista"], 34],
      ["Berta Salcedo", "Restaurante Doña Berta", "Propietaria", "cliente", "Visita", ["Restaurante"], 160],
      ["Tomás Iriarte", "Coworking Andamio", "Administrador", "contactado", "Sitio web", ["Oficina"], 9],
      ["Rocío Paredes", "Panadería El Trigal", "Gerente", "cliente", "Instagram", ["Cafetería", "Mayorista"], 120],
      ["Esteban Quiroga", null, null, "nuevo", "WhatsApp", [], 0],
      ["Lucía Fernández", null, null, "nuevo", "Instagram", ["Urgente"], 1],
      ["Andrés Villalobos", null, "Barista", "contactado", "WhatsApp", ["Cafetería"], 5],
      ["Camila Duarte", "Hotel Mirador del Valle", "Recepción", "contactado", "Referido", [], 30],
      ["Nicolás Bermúdez", null, null, "inactivo", "Facebook", [], 75],
      ["Valentina Ríos", null, "Organizadora de eventos", "calificado", "WhatsApp", [], 12],
      ["Óscar Medina", "Coworking Andamio", "Socio", "cliente", "Referido", ["Oficina"], 95],
    ];
    const contacts = await tx
      .insert(t.contacts)
      .values(
        people.map(([name, comp, position, stg, source, , days], i) => {
          const phone = `+1202555${String(110 + i).padStart(4, "0")}`;
          const email = `${name.split(" ")[0]!.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()}@example.com`;
          return {
            ...base,
            name,
            position,
            source,
            phone,
            phoneKey: phoneKey(phone),
            email: i % 3 === 2 ? null : email,
            companyId: comp ? company(comp) : null,
            stage: stg,
            marketingOptIn: stg === "cliente",
            marketingOptInAt: stg === "cliente" ? ago(days) : null,
            createdAt: ago(days, 2),
          };
        }),
      )
      .onConflictDoNothing()
      .returning();
    const contact = (name: string) => contacts.find((c) => c.name === name);
    const links = people.flatMap(([name, , , , , names]) =>
      names.flatMap((n) => {
        const c = contact(name);
        const tag = tagId.get(n);
        return c && tag ? [{ contactId: c.id, tagId: tag }] : [];
      }),
    );
    if (links.length) await tx.insert(t.contactTags).values(links).onConflictDoNothing();

    type DealRow = [string, string, string, number, { close?: number; closed?: number; lost?: string; moved?: number }];
    const dealRows: DealRow[] = [
      ["Cafetera de dos grupos", "Mariana Ochoa", stage(3), 4200, { close: 4, moved: 2 }],
      ["Equipamiento del restaurante del hotel", "Julián Restrepo", stage(2), 9800, { close: 15, moved: 6 }],
      ["Alquiler de cafetera para oficina", "Tomás Iriarte", stage(1), 960, { close: 20, moved: 3 }],
      ["Barra de café para eventos", "Valentina Ríos", stage(2), 1850, { close: 9, moved: 1 }],
      ["Capacitación de baristas", "Andrés Villalobos", stage(0), 380, { close: 25, moved: 5 }],
      ["Consulta por molino", "Lucía Fernández", stage(0), 640, { moved: 1 }],
      ["Contrato anual de café en grano", "Rocío Paredes", stage(1), 3100, { close: 12, moved: 8 }],
      ["Segunda cafetera para terraza", "Berta Salcedo", won.id, 3900, { closed: 5 }],
      ["Mantenimiento preventivo anual", "Óscar Medina", won.id, 720, { closed: 11 }],
      ["Molino profesional", "Rocío Paredes", won.id, 890, { closed: 38 }],
      ["Cafetera automática", "Óscar Medina", won.id, 2600, { closed: 47 }],
      ["Café en grano trimestral", "Berta Salcedo", won.id, 1450, { closed: 70 }],
      ["Kit de apertura", "Rocío Paredes", won.id, 5200, { closed: 101 }],
      ["Cafetera de un grupo", "Berta Salcedo", won.id, 2300, { closed: 128 }],
      ["Accesorios de barra", "Óscar Medina", won.id, 410, { closed: 150 }],
      ["Cafetera para food truck", "Nicolás Bermúdez", lost.id, 1900, { closed: 29, lost: "Precio" }],
      ["Alquiler por temporada", "Camila Duarte", lost.id, 1200, { closed: 16, lost: "No era el momento" }],
      ["Renovación de equipos", "Julián Restrepo", lost.id, 4400, { closed: 62, lost: "Eligió a la competencia" }],
    ];
    const deals = await tx
      .insert(t.deals)
      .values(
        dealRows.map(([title, who, stageId, usd, o], position) => {
          const c = contact(who);
          const closedAt = o.closed !== undefined ? ago(o.closed) : null;
          return {
            ...base,
            title,
            stageId,
            position,
            contactId: c?.id ?? null,
            companyId: c?.companyId ?? null,
            amount: price(usd),
            expectedClose: o.close ? addDays(today, o.close) : null,
            stageChangedAt: closedAt ?? ago(o.moved ?? 0),
            closedAt,
            lostReason: o.lost ?? null,
            createdAt: closedAt ? new Date(closedAt.getTime() - 14 * 86_400_000) : ago((o.moved ?? 0) + 4),
          };
        }),
      )
      .returning();
    const deal = (title: string) => deals.find((d) => d.title === title)!;

    await tx.insert(t.tasks).values([
      { isDemo: true, assigneeId: adminId, title: "Llamar para confirmar la visita técnica", type: "llamada", priority: "alta", dueAt: at(0, "17:00"), contactId: contact("Mariana Ochoa")?.id, dealId: deal("Cafetera de dos grupos").id },
      { isDemo: true, assigneeId: adminId, title: "Enviar ficha técnica de la cafetera", type: "whatsapp", dueAt: at(-1, "11:00"), contactId: contact("Julián Restrepo")?.id, dealId: deal("Equipamiento del restaurante del hotel").id },
      { isDemo: true, assigneeId: adminId, title: "Demostración en el coworking", type: "reunion", dueAt: at(2, "10:30"), contactId: contact("Tomás Iriarte")?.id },
      { isDemo: true, assigneeId: adminId, title: "Preguntar por el evento de fin de mes", type: "whatsapp", dueAt: at(4, "09:00"), contactId: contact("Valentina Ríos")?.id },
      { isDemo: true, assigneeId: adminId, title: "Actualizar la lista de precios", type: "otra", priority: "baja" },
      { isDemo: true, assigneeId: adminId, title: "Coordinar la entrega de la terraza", type: "llamada", dueAt: at(-3, "12:00"), completedAt: ago(3), contactId: contact("Berta Salcedo")?.id },
    ]);

    const products = await tx
      .insert(t.products)
      .values([
        { isDemo: true, name: "Cafetera espresso de dos grupos", sku: "CAF-2G", price: price(3800), unit: "pieza", description: "Caldera de 11 litros, 220 V. Incluye instalación." },
        { isDemo: true, name: "Cafetera espresso de un grupo", sku: "CAF-1G", price: price(2300), unit: "pieza" },
        { isDemo: true, name: "Molino profesional", sku: "MOL-01", price: price(640), unit: "pieza" },
        { isDemo: true, name: "Café en grano, tueste medio", sku: "GRA-1K", price: price(18), unit: "kg" },
        { isDemo: true, name: "Mantenimiento preventivo", sku: "SRV-MP", price: price(90), unit: "visita" },
        { isDemo: true, name: "Capacitación de baristas", sku: "SRV-CB", price: price(380), unit: "sesión" },
      ])
      .returning();
    const line = (name: string, quantity: number, discountPct = 0) => {
      const p = products.find((x) => x.name === name)!;
      return { productId: p.id, description: p.name, quantity, unitPrice: p.price, discountPct, taxRate: s.taxRate };
    };
    const quoteRows = [
      { who: "Mariana Ochoa", deal: "Cafetera de dos grupos", status: "enviada", days: 2, items: [line("Cafetera espresso de dos grupos", 1), line("Capacitación de baristas", 1), line("Café en grano, tueste medio", 5)] },
      { who: "Julián Restrepo", deal: "Equipamiento del restaurante del hotel", status: "borrador", days: 1, items: [line("Cafetera espresso de dos grupos", 2, 5), line("Molino profesional", 2), line("Mantenimiento preventivo", 12, 10)] },
      { who: "Berta Salcedo", deal: "Segunda cafetera para terraza", status: "aceptada", days: 8, items: [line("Cafetera espresso de un grupo", 1), line("Molino profesional", 1), line("Café en grano, tueste medio", 10)] },
    ] as const;
    let quoteNumber = s.quoteNextNumber;
    for (const q of quoteRows) {
      const c = contact(q.who);
      const [created] = await tx
        .insert(t.quotes)
        .values({
          ...base,
          number: `${s.quotePrefix}${String(quoteNumber++).padStart(4, "0")}`,
          publicToken: randomToken(24),
          contactId: c?.id ?? null,
          companyId: c?.companyId ?? null,
          dealId: deal(q.deal).id,
          status: q.status,
          issueDate: addDays(today, -q.days),
          validUntil: addDays(today, 15 - q.days),
          currency: s.currency,
          taxName: s.taxName,
          ...quoteTotals([...q.items]),
          respondedAt: q.status === "aceptada" ? ago(6) : null,
          createdAt: ago(q.days),
        })
        .returning();
      await tx.insert(t.quoteItems).values(q.items.map((item, position) => ({ ...item, quoteId: created!.id, position })));
    }
    await tx.update(t.settings).set({ quoteNextNumber: quoteNumber }).where(eq(t.settings.id, 1));

    type Line = ["in" | "out" | "nota", number, string];
    const chats: Record<string, { unread: number; lines: Line[] }> = {
      "Mariana Ochoa": {
        unread: 0,
        lines: [
          ["in", 1500, "Hola, ¿la cafetera de dos grupos funciona con 110 V?"],
          ["out", 1490, "¡Hola, Mariana! Trabaja con 220 V. La instalación eléctrica va incluida en el precio."],
          ["in", 200, "Perfecto. ¿Pueden venir a revisar el espacio esta semana?"],
          ["nota", 195, "Tiene el tablero en la cocina. Llevar cable de 10 m."],
          ["out", 180, "Claro, te confirmo la hora hoy mismo por la tarde."],
        ],
      },
      "Esteban Quiroga": {
        unread: 2,
        lines: [
          ["in", 34, "Buenas, vi su página. ¿Hacen envíos fuera de la ciudad?"],
          ["in", 33, "Me interesan 10 kg de café en grano al mes"],
        ],
      },
      "Lucía Fernández": {
        unread: 1,
        lines: [
          ["in", 1300, "Hola! Precio del molino por favor"],
          ["out", 1280, `Hola, Lucía. El molino profesional está en ${new Intl.NumberFormat("es").format(price(640))} ${s.currency}, con un año de garantía.`],
          ["in", 95, "¿Y lo tienen para entrega hoy? Se me dañó el que tenía 😩"],
        ],
      },
      "Valentina Ríos": {
        unread: 0,
        lines: [
          ["in", 2700, "¿Tienen barra de café para un evento de 120 personas?"],
          ["out", 2650, "Sí. Incluye dos baristas, 4 horas de servicio y todos los insumos."],
          ["in", 2600, "Me encanta, lo consulto con el cliente y te aviso"],
        ],
      },
      "Rocío Paredes": {
        unread: 0,
        lines: [
          ["out", 5900, "Hola, Rocío. Ya salió tu pedido de café de este mes."],
          ["in", 5880, "Gracias!! Como siempre súper puntuales"],
        ],
      },
    };
    for (const [name, chat] of Object.entries(chats)) {
      const c = contact(name);
      if (!c) continue;
      const when = (min: number) => new Date(now - min * 60_000);
      const visible = chat.lines.filter(([d]) => d !== "nota");
      const last = visible[visible.length - 1]!;
      const lastIn = [...chat.lines].reverse().find(([d]) => d === "in");
      const [conversation] = await tx
        .insert(t.conversations)
        .values({
          contactId: c.id,
          assigneeId: adminId,
          unreadCount: chat.unread,
          lastMessageAt: when(last[1]),
          lastInboundAt: lastIn ? when(lastIn[1]) : null,
          lastDirection: last[0] === "in" ? "in" : "out",
          lastPreview: preview("text", last[2]),
        })
        .returning();
      await tx.insert(t.messages).values(
        chat.lines.map(([direction, min, body]) => ({
          conversationId: conversation!.id,
          direction,
          body,
          status: direction === "out" ? ("simulado" as const) : ("recibido" as const),
          isSimulated: true,
          userId: direction === "in" ? null : adminId,
          createdAt: when(min),
        })),
      );
    }

    await tx.insert(t.activities).values([
      { kind: "llamada", body: "Quiere abrir con el equipo instalado. Le preocupa el tiempo de entrega.", contactId: contact("Mariana Ochoa")?.id, dealId: deal("Cafetera de dos grupos").id, userId: adminId, createdAt: ago(3) },
      { kind: "reunion", body: "Visita al hotel: necesitan dos equipos y un contrato de mantenimiento mensual.", contactId: contact("Julián Restrepo")?.id, dealId: deal("Equipamiento del restaurante del hotel").id, userId: adminId, createdAt: ago(6) },
      { kind: "nota", body: "Prefiere que le escriban por la mañana.", contactId: contact("Berta Salcedo")?.id, userId: adminId, createdAt: ago(20) },
    ]);

    await tx
      .insert(t.waTemplates)
      .values([
        {
          isDemo: true,
          name: "retomar_conversacion",
          language: "es",
          category: "MARKETING",
          status: "APPROVED",
          components: [
            { type: "BODY", text: "Hola {{1}}, te escribimos de {{2}}. ¿Seguimos con tu pedido? Con gusto resolvemos tus dudas.", example: { body_text: [["Ana", "Café del Norte"]] } },
            { type: "FOOTER", text: "Responde BAJA para no recibir más mensajes" },
            { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Sí, me interesa" }, { type: "QUICK_REPLY", text: "Ahora no" }] },
          ],
        },
        {
          isDemo: true,
          name: "recordatorio_visita",
          language: "es",
          category: "UTILITY",
          status: "APPROVED",
          components: [
            { type: "BODY", text: "Hola {{1}}, te recordamos la visita técnica del {{2}} a las {{3}}. ¿Nos confirmas?", example: { body_text: [["Ana", "lunes 12", "10:00"]] } },
          ],
        },
      ])
      .onConflictDoNothing();
    await tx
      .insert(t.quickReplies)
      .values([
        { shortcut: "hola", body: "¡Hola! Gracias por escribirnos. ¿En qué te podemos ayudar?" },
        { shortcut: "envios", body: "Hacemos envíos a todo el país. El costo depende de la ciudad: ¿a dónde lo enviamos?" },
        { shortcut: "pagos", body: "Aceptamos transferencia, tarjeta y pago contra entrega." },
      ])
      .onConflictDoNothing();
  });
}
