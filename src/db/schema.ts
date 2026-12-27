import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (v) => v,
  fromDriver: (v) => Buffer.from(v),
});

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () =>
  ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const isDemo = () => boolean("is_demo").notNull().default(false);
const money = (name: string) => numeric(name, { precision: 14, scale: 2, mode: "number" });

export type BusinessHours = Record<string, { from: string; to: string } | null>;

/*
 * Tablas de UNA empresa. Cada empresa tiene su propia copia en un esquema de PostgreSQL
 * ("emp_<id>"), así que aquí no hace falta ninguna columna que diga de quién es cada fila.
 * Lo que es común a todas (la lista de empresas, los administradores) está en platform.ts.
 */

/** Una sola fila (id = 1) con la configuración de la empresa. */
export const settings = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  companyName: text("company_name").notNull().default("Mi empresa"),
  companyTaxId: text("company_tax_id"),
  companyAddress: text("company_address"),
  companyEmail: text("company_email"),
  companyPhone: text("company_phone"),
  currency: text("currency").notNull().default("USD"),
  country: text("country").notNull().default("US"),
  timezone: text("timezone").notNull().default("America/New_York"),
  quotePrefix: text("quote_prefix").notNull().default("COT-"),
  quoteNextNumber: integer("quote_next_number").notNull().default(1),
  quoteTerms: text("quote_terms"),
  taxName: text("tax_name").notNull().default("IVA"),
  taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),

  waPhoneNumberId: text("wa_phone_number_id"),
  waWabaId: text("wa_waba_id"),
  waAccessTokenEnc: text("wa_access_token_enc"),
  waAppSecretEnc: text("wa_app_secret_enc"),
  waVerifyToken: text("wa_verify_token"),
  waApiVersion: text("wa_api_version").notNull().default("v25.0"),
  waDisplayPhone: text("wa_display_phone"),
  waVerifiedName: text("wa_verified_name"),
  waConnectedAt: ts("wa_connected_at"),

  autoAssign: boolean("auto_assign").notNull().default(false),
  autoCreateDeal: boolean("auto_create_deal").notNull().default(false),
  welcomeEnabled: boolean("welcome_enabled").notNull().default(false),
  welcomeMessage: text("welcome_message"),
  awayEnabled: boolean("away_enabled").notNull().default(false),
  awayMessage: text("away_message"),
  businessHours: jsonb("business_hours").$type<BusinessHours>(),
  updatedAt: updatedAt(),
});

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "vendedor"] }).notNull().default("vendedor"),
  active: boolean("active").notNull().default(true),
  /** Acceso de la plataforma para dar soporte: no tiene contraseña ni recibe clientes asignados. */
  isSupport: boolean("is_support").notNull().default(false),
  lastAssignedAt: ts("last_assigned_at"),
  lastLoginAt: ts("last_login_at"),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

const ownerId = (name = "owner_id") =>
  uuid(name).references(() => users.id, { onDelete: "set null" });

export const companies = pgTable(
  "companies",
  {
    id: id(),
    name: text("name").notNull(),
    taxId: text("tax_id"),
    industry: text("industry"),
    website: text("website"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    city: text("city"),
    notes: text("notes"),
    ownerId: ownerId(),
    isDemo: isDemo(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("companies_name_idx").on(t.name)],
);

export const CONTACT_STAGES = ["nuevo", "contactado", "calificado", "cliente", "inactivo"] as const;

/**
 * `phone` puede ser nulo: desde 2026 WhatsApp permite escribir a una empresa
 * con nombre de usuario, sin revelar el número. En ese caso el contacto se
 * identifica por `waUserId` (BSUID).
 */
export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    phoneKey: text("phone_key"),
    waId: text("wa_id"),
    waUserId: text("wa_user_id"),
    waUsername: text("wa_username"),
    marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
    marketingOptInAt: ts("marketing_opt_in_at"),
    optedOutAt: ts("opted_out_at"),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    position: text("position"),
    source: text("source"),
    stage: text("stage", { enum: CONTACT_STAGES }).notNull().default("nuevo"),
    city: text("city"),
    notes: text("notes"),
    ownerId: ownerId(),
    isDemo: isDemo(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("contacts_phone_key_uq").on(t.phoneKey),
    uniqueIndex("contacts_wa_user_id_uq").on(t.waUserId),
    index("contacts_name_idx").on(t.name),
    index("contacts_company_idx").on(t.companyId),
    index("contacts_created_idx").on(t.createdAt),
  ],
);

export const tags = pgTable("tags", {
  id: id(),
  name: text("name").notNull().unique(),
  color: text("color").notNull().default("gris"),
  createdAt: createdAt(),
});

export const contactTags = pgTable(
  "contact_tags",
  {
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.contactId, t.tagId] }), index("contact_tags_tag_idx").on(t.tagId)],
);

export const pipelineStages = pgTable("pipeline_stages", {
  id: id(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  probability: integer("probability").notNull().default(0),
  kind: text("kind", { enum: ["abierta", "ganada", "perdida"] }).notNull().default("abierta"),
});

export const deals = pgTable(
  "deals",
  {
    id: id(),
    title: text("title").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => pipelineStages.id, { onDelete: "restrict" }),
    amount: money("amount").notNull().default(0),
    expectedClose: date("expected_close"),
    ownerId: ownerId(),
    notes: text("notes"),
    lostReason: text("lost_reason"),
    position: doublePrecision("position").notNull().default(0),
    stageChangedAt: ts("stage_changed_at").notNull().defaultNow(),
    closedAt: ts("closed_at"),
    isDemo: isDemo(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("deals_stage_idx").on(t.stageId, t.position),
    index("deals_contact_idx").on(t.contactId),
    index("deals_company_idx").on(t.companyId),
    index("deals_closed_idx").on(t.closedAt),
  ],
);

export const TASK_TYPES = ["llamada", "whatsapp", "reunion", "correo", "otra"] as const;

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    title: text("title").notNull(),
    description: text("description"),
    type: text("type", { enum: TASK_TYPES }).notNull().default("otra"),
    priority: text("priority", { enum: ["baja", "normal", "alta"] }).notNull().default("normal"),
    dueAt: ts("due_at"),
    completedAt: ts("completed_at"),
    assigneeId: ownerId("assignee_id"),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    isDemo: isDemo(),
    createdAt: createdAt(),
  },
  (t) => [
    index("tasks_due_idx").on(t.completedAt, t.dueAt),
    index("tasks_contact_idx").on(t.contactId),
    index("tasks_deal_idx").on(t.dealId),
  ],
);

/** Historial de un contacto, empresa o negocio (notas, llamadas y cambios automáticos). */
export const activities = pgTable(
  "activities",
  {
    id: id(),
    kind: text("kind", { enum: ["nota", "llamada", "reunion", "correo", "sistema"] })
      .notNull()
      .default("nota"),
    body: text("body").notNull(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "cascade" }),
    userId: ownerId("user_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("activities_contact_idx").on(t.contactId, t.createdAt),
    index("activities_company_idx").on(t.companyId, t.createdAt),
    index("activities_deal_idx").on(t.dealId, t.createdAt),
    index("activities_created_idx").on(t.createdAt),
  ],
);

export const products = pgTable("products", {
  id: id(),
  name: text("name").notNull(),
  sku: text("sku"),
  description: text("description"),
  price: money("price").notNull().default(0),
  unit: text("unit"),
  active: boolean("active").notNull().default(true),
  isDemo: isDemo(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const QUOTE_STATUSES = ["borrador", "enviada", "aceptada", "rechazada"] as const;

export const quotes = pgTable(
  "quotes",
  {
    id: id(),
    number: text("number").notNull().unique(),
    publicToken: text("public_token").notNull().unique(),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
    status: text("status", { enum: QUOTE_STATUSES }).notNull().default("borrador"),
    issueDate: date("issue_date").notNull(),
    validUntil: date("valid_until"),
    currency: text("currency").notNull(),
    taxName: text("tax_name").notNull().default("IVA"),
    subtotal: money("subtotal").notNull().default(0),
    discount: money("discount").notNull().default(0),
    tax: money("tax").notNull().default(0),
    total: money("total").notNull().default(0),
    notes: text("notes"),
    terms: text("terms"),
    ownerId: ownerId(),
    viewedAt: ts("viewed_at"),
    respondedAt: ts("responded_at"),
    isDemo: isDemo(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("quotes_contact_idx").on(t.contactId),
    index("quotes_deal_idx").on(t.dealId),
    index("quotes_created_idx").on(t.createdAt),
  ],
);

export const quoteItems = pgTable(
  "quote_items",
  {
    id: id(),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 3, mode: "number" }).notNull().default(1),
    unitPrice: money("unit_price").notNull().default(0),
    discountPct: numeric("discount_pct", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("quote_items_quote_idx").on(t.quoteId)],
);

/* ------------------------------ WhatsApp ------------------------------ */

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    contactId: uuid("contact_id")
      .notNull()
      .unique()
      .references(() => contacts.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["abierta", "cerrada"] }).notNull().default("abierta"),
    assigneeId: ownerId("assignee_id"),
    unreadCount: integer("unread_count").notNull().default(0),
    lastMessageAt: ts("last_message_at").notNull().defaultNow(),
    /** Último mensaje del cliente: define la ventana de 24 horas. */
    lastInboundAt: ts("last_inbound_at"),
    lastDirection: text("last_direction", { enum: ["in", "out"] }),
    lastPreview: text("last_preview"),
    lastAutoReplyAt: ts("last_auto_reply_at"),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_last_idx").on(t.lastMessageAt)],
);

export const mediaFiles = pgTable("media_files", {
  id: id(),
  waMediaId: text("wa_media_id"),
  mime: text("mime").notNull(),
  filename: text("filename"),
  size: integer("size"),
  status: text("status", { enum: ["pendiente", "listo", "error"] }).notNull().default("pendiente"),
  error: text("error"),
  data: bytea("data"),
  createdAt: createdAt(),
});

export const MESSAGE_STATUSES = [
  "pendiente",
  "enviado",
  "entregado",
  "leido",
  "fallido",
  "recibido",
  "simulado",
] as const;

export const messages = pgTable(
  "messages",
  {
    id: id(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    /** `nota` = comentario interno del equipo, el cliente no lo ve. */
    direction: text("direction", { enum: ["in", "out", "nota"] }).notNull(),
    type: text("type").notNull().default("text"),
    body: text("body"),
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    mediaId: uuid("media_id").references(() => mediaFiles.id, { onDelete: "set null" }),
    waMessageId: text("wa_message_id").unique(),
    replyToId: uuid("reply_to_id").references((): AnyPgColumn => messages.id, { onDelete: "set null" }),
    status: text("status", { enum: MESSAGE_STATUSES }).notNull(),
    errorCode: integer("error_code"),
    errorMessage: text("error_message"),
    templateName: text("template_name"),
    reaction: text("reaction"),
    userId: ownerId("user_id"),
    isAuto: boolean("is_auto").notNull().default(false),
    isSimulated: boolean("is_simulated").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("messages_created_idx").on(t.createdAt),
  ],
);

export type TemplateComponent = {
  type: string;
  format?: string;
  text?: string;
  buttons?: { type: string; text: string; url?: string; phone_number?: string }[];
  example?: Record<string, unknown>;
};

export const waTemplates = pgTable(
  "wa_templates",
  {
    id: id(),
    waTemplateId: text("wa_template_id"),
    name: text("name").notNull(),
    language: text("language").notNull(),
    category: text("category").notNull(),
    status: text("status").notNull(),
    parameterFormat: text("parameter_format").notNull().default("POSITIONAL"),
    rejectedReason: text("rejected_reason"),
    components: jsonb("components").$type<TemplateComponent[]>().notNull(),
    isDemo: isDemo(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("wa_templates_name_lang_uq").on(t.name, t.language)],
);

export const quickReplies = pgTable("quick_replies", {
  id: id(),
  shortcut: text("shortcut").notNull().unique(),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

/** Copia de cada aviso de Meta: permite diagnosticar y reprocesar. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    payload: jsonb("payload").$type<unknown>().notNull(),
    summary: text("summary"),
    error: text("error"),
    processedAt: ts("processed_at"),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [index("webhook_events_received_idx").on(t.receivedAt)],
);

/* ------------------------------ Relaciones ------------------------------ */

export const contactsRelations = relations(contacts, ({ one, many }) => ({
  company: one(companies, { fields: [contacts.companyId], references: [companies.id] }),
  owner: one(users, { fields: [contacts.ownerId], references: [users.id] }),
  tags: many(contactTags),
  deals: many(deals),
  conversation: one(conversations, { fields: [contacts.id], references: [conversations.contactId] }),
}));
export const contactTagsRelations = relations(contactTags, ({ one }) => ({
  contact: one(contacts, { fields: [contactTags.contactId], references: [contacts.id] }),
  tag: one(tags, { fields: [contactTags.tagId], references: [tags.id] }),
}));
export const companiesRelations = relations(companies, ({ one, many }) => ({
  owner: one(users, { fields: [companies.ownerId], references: [users.id] }),
  contacts: many(contacts),
  deals: many(deals),
}));
export const dealsRelations = relations(deals, ({ one }) => ({
  contact: one(contacts, { fields: [deals.contactId], references: [contacts.id] }),
  company: one(companies, { fields: [deals.companyId], references: [companies.id] }),
  stage: one(pipelineStages, { fields: [deals.stageId], references: [pipelineStages.id] }),
  owner: one(users, { fields: [deals.ownerId], references: [users.id] }),
}));
export const tasksRelations = relations(tasks, ({ one }) => ({
  assignee: one(users, { fields: [tasks.assigneeId], references: [users.id] }),
  contact: one(contacts, { fields: [tasks.contactId], references: [contacts.id] }),
  deal: one(deals, { fields: [tasks.dealId], references: [deals.id] }),
}));
export const activitiesRelations = relations(activities, ({ one }) => ({
  user: one(users, { fields: [activities.userId], references: [users.id] }),
  contact: one(contacts, { fields: [activities.contactId], references: [contacts.id] }),
  deal: one(deals, { fields: [activities.dealId], references: [deals.id] }),
  company: one(companies, { fields: [activities.companyId], references: [companies.id] }),
}));
export const quotesRelations = relations(quotes, ({ one, many }) => ({
  contact: one(contacts, { fields: [quotes.contactId], references: [contacts.id] }),
  company: one(companies, { fields: [quotes.companyId], references: [companies.id] }),
  deal: one(deals, { fields: [quotes.dealId], references: [deals.id] }),
  owner: one(users, { fields: [quotes.ownerId], references: [users.id] }),
  items: many(quoteItems),
}));
export const quoteItemsRelations = relations(quoteItems, ({ one }) => ({
  quote: one(quotes, { fields: [quoteItems.quoteId], references: [quotes.id] }),
}));
export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  contact: one(contacts, { fields: [conversations.contactId], references: [contacts.id] }),
  assignee: one(users, { fields: [conversations.assigneeId], references: [users.id] }),
  messages: many(messages),
}));
export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, { fields: [messages.conversationId], references: [conversations.id] }),
  user: one(users, { fields: [messages.userId], references: [users.id] }),
}));

export const now = sql`now()`;

export type Settings = typeof settings.$inferSelect;
export type User = typeof users.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type Deal = typeof deals.$inferSelect;
export type Stage = typeof pipelineStages.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type WaTemplate = typeof waTemplates.$inferSelect;
export type Tag = typeof tags.$inferSelect;
export type Quote = typeof quotes.$inferSelect;
export type QuoteItem = typeof quoteItems.$inferSelect;
export type Product = typeof products.$inferSelect;
