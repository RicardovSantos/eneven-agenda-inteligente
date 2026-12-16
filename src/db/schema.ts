import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { SignupOrigin } from "@/lib/signup-origin";

export const tenantStatus = pgEnum("tenant_status", [
  "trial",
  "active",
  "past_due",
  "read_only",
  "canceled",
]);

export const membershipRole = pgEnum("membership_role", [
  "owner",
  "reception",
  "staff",
]);

export const emailTokenPurpose = pgEnum("email_token_purpose", [
  "verify",
  "reset",
]);

export const bookingStatus = pgEnum("booking_status", [
  "scheduled",
  "confirmed",
  "completed",
  "no_show",
  "canceled",
  /** Reservado pela página pública, esperando o sinal (ocupa o horário; não notifica nem vai ao Google). */
  "awaiting_deposit",
]);

export const invitationRole = pgEnum("invitation_role", [
  "owner",
  "reception",
  "staff",
]);

export const bookingSource = pgEnum("booking_source", ["public", "panel"]);

export const canceledBy = pgEnum("canceled_by", ["customer", "staff"]);

export const whatsappMessageStatus = pgEnum("whatsapp_message_status", [
  "queued",
  "sending",
  "sent",
  "delivered",
  "read",
  "failed",
]);

export const whatsappTemplateType = pgEnum("whatsapp_template_type", [
  "booking_created",
  "reminder_eve",
  "reminder_2h",
  "rescheduled",
  "canceled",
]);

/** `bytea` como `Buffer` (usado para o logo do estabelecimento). */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (value) => value,
  fromDriver: (value) => Buffer.from(value),
});

const timestamptz = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

/**
 * Planos da plataforma (catálogo global: sem `tenant_id`, sem RLS e sem grant
 * para `agenda_app`). Populada pela migração `0005_plano3.sql`.
 */
export const plans = pgTable("plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** `essencial` | `profissional` | `studio`. */
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  /** Preço mensal em centavos. */
  priceCents: integer("price_cents").notNull(),
  /** Nulo = profissionais ilimitados. */
  maxProfessionals: integer("max_professionals"),
  monthlyMessages: integer("monthly_messages").notNull(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull(),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
});

/** Estabelecimento (tenant). */
export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  status: tenantStatus("status").notNull().default("trial"),
  trialEndsAt: timestamptz("trial_ends_at").notNull(),
  pastDueAt: timestamptz("past_due_at"),
  /** Até quando o plano está pago por Pix ou boleto (nulo: só cartão ou nunca pagou assim). */
  paidUntil: timestamptz("paid_until"),
  timezone: text("timezone").notNull().default("America/Sao_Paulo"),
  brandColor: text("brand_color"),
  logoUrl: text("logo_url"),
  whatsapp: text("whatsapp"),
  address: text("address"),
  instagram: text("instagram"),
  facebook: text("facebook"),
  about: text("about"),
  /** Frase de destaque sobre o carrossel da página pública. */
  heroTitle: text("hero_title"),
  heroSubtitle: text("hero_subtitle"),
  /** Intervalo entre horários oferecidos na reserva online (minutos). */
  slotIntervalMin: integer("slot_interval_min").notNull().default(15),
  /** Antecedência mínima para reservar (minutos). */
  minNoticeMin: integer("min_notice_min").notNull().default(60),
  /** Até quantos dias à frente a agenda aceita reservas. */
  maxDaysAhead: integer("max_days_ahead").notNull().default(60),
  /** Janela antes do horário em que o cliente ainda pode cancelar sozinho (minutos). */
  cancelWindowMin: integer("cancel_window_min").notNull().default(120),
  onboardingCompletedAt: timestamptz("onboarding_completed_at"),
  /**
   * Plano contratado. Em 0004 a coluna nasce nula; 0005 preenche com o
   * Essencial e aplica `SET NOT NULL` (o drizzle-kit só gera a forma final).
   */
  planId: uuid("plan_id")
    .notNull()
    .references(() => plans.id, { onDelete: "restrict" }),
  /** Primeira vez que o estabelecimento virou `active`. */
  activatedAt: timestamptz("activated_at"),
  /**
   * De onde veio quem criou a conta (UTMs e identificador de clique do anúncio). Nulo em contas
   * anteriores a este campo, criadas pela plataforma ou sem origem na visita.
   */
  signupOrigin: jsonb("signup_origin").$type<SignupOrigin>(),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Sempre em minúsculas (garantido por constraint). */
    email: text("email").notNull().unique(),
    /** Nulo em contas criadas só com o Google (entram pelo Google; podem criar senha em "esqueci minha senha"). */
    passwordHash: text("password_hash"),
    name: text("name").notNull(),
    isSuperAdmin: boolean("is_super_admin").notNull().default(false),
    emailVerifiedAt: timestamptz("email_verified_at"),
    lastLoginAt: timestamptz("last_login_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [check("users_email_lowercase", sql`${t.email} = lower(${t.email})`)],
);

/** Conta de um provedor de login externo (hoje só `"google"`) ligada a um usuário. */
export const oauthAccounts = pgTable(
  "oauth_accounts",
  {
    provider: text("provider").notNull(),
    /** Identificador estável do usuário no provedor (`sub` do Google). */
    providerUserId: text("provider_user_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** E-mail da conta no provedor no momento do vínculo (informativo). */
    email: text("email").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerUserId] }),
    index("oauth_accounts_user_id_idx").on(t.userId),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    role: membershipRole("role").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.tenantId] }),
    index("memberships_tenant_id_idx").on(t.tenantId),
  ],
);

/** `id` é o hash SHA-256 do token da sessão (o token em si nunca é gravado). */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id").references(() => tenants.id, {
      onDelete: "cascade",
    }),
    expiresAt: timestamptz("expires_at").notNull(),
    /** Preenchido quando um super admin entra em modo suporte nesta sessão. */
    supportStartedAt: timestamptz("support_started_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

/** `id` é o hash do token enviado por e-mail. */
export const emailTokens = pgTable(
  "email_tokens",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: emailTokenPurpose("purpose").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    usedAt: timestamptz("used_at"),
  },
  (t) => [index("email_tokens_user_id_idx").on(t.userId)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    tenantId: uuid("tenant_id").references(() => tenants.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    details: jsonb("details"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [index("audit_log_tenant_id_idx").on(t.tenantId)],
);

/**
 * Isolamento entre tenants também nas referências: as FKs entre tabelas de
 * tenant são compostas (`tenant_id`, `id`) e apontam para `UNIQUE (tenant_id, id)`.
 * Sem isso, a checagem de FK (que roda como dono da tabela, ignorando RLS)
 * deixaria um tenant referenciar linhas de outro.
 */
const tenantIdColumn = () =>
  uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" });

/** Logo enviado pelo estabelecimento (um por tenant). */
export const tenantLogos = pgTable("tenant_logos", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  data: bytea("data").notNull(),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
});

/** Imagens do carrossel da página pública (até 3 por tenant, já em WebP). */
export const tenantPhotos = pgTable(
  "tenant_photos",
  {
    tenantId: tenantIdColumn(),
    slot: smallint("slot").notNull(),
    mime: text("mime").notNull(),
    data: bytea("data").notNull(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "tenant_photos_pk", columns: [t.tenantId, t.slot] }),
    check("tenant_photos_slot_range", sql`${t.slot} between 0 and 2`),
  ],
);

/** Horário de funcionamento (vários intervalos por dia; weekday 0 = domingo). */
export const businessHours = pgTable(
  "business_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    weekday: smallint("weekday").notNull(),
    startsAt: time("starts_at").notNull(),
    endsAt: time("ends_at").notNull(),
  },
  (t) => [
    index("business_hours_tenant_id_idx").on(t.tenantId),
    check("business_hours_weekday_range", sql`${t.weekday} between 0 and 6`),
    check("business_hours_interval_order", sql`${t.startsAt} < ${t.endsAt}`),
  ],
);

export const professionals = pgTable(
  "professionals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    /** Cargo exibido na equipe da página pública ("Barbeiro"). */
    title: text("title"),
    color: text("color"),
    /** Quando a foto foi enviada (versão do endereço público); nulo = sem foto. */
    photoUpdatedAt: timestamptz("photo_updated_at"),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Removido da equipe: some das telas, mas o histórico de agendamentos continua. */
    archivedAt: timestamptz("archived_at"),
    /** Comissão padrão em % (0–100); nulo = sem comissão. Só vale com o módulo de comissões ligado. */
    commissionPercent: smallint("commission_percent"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("professionals_tenant_id_idx").on(t.tenantId),
    unique("professionals_tenant_id_id_unique").on(t.tenantId, t.id),
    check("professionals_commission_check", sql`${t.commissionPercent} is null or ${t.commissionPercent} between 0 and 100`),
  ],
);

/** Foto do profissional (uma por profissional, já em WebP). */
export const professionalPhotos = pgTable(
  "professional_photos",
  {
    tenantId: tenantIdColumn(),
    professionalId: uuid("professional_id").notNull(),
    mime: text("mime").notNull(),
    data: bytea("data").notNull(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "professional_photos_pk", columns: [t.tenantId, t.professionalId] }),
    foreignKey({
      name: "professional_photos_professional_fk",
      columns: [t.tenantId, t.professionalId],
      foreignColumns: [professionals.tenantId, professionals.id],
    }).onDelete("cascade"),
  ],
);

/** Horário de trabalho de cada profissional (vários intervalos por dia). */
export const professionalHours = pgTable(
  "professional_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    professionalId: uuid("professional_id").notNull(),
    weekday: smallint("weekday").notNull(),
    startsAt: time("starts_at").notNull(),
    endsAt: time("ends_at").notNull(),
  },
  (t) => [
    foreignKey({
      name: "professional_hours_professional_fk",
      columns: [t.tenantId, t.professionalId],
      foreignColumns: [professionals.tenantId, professionals.id],
    }).onDelete("cascade"),
    index("professional_hours_tenant_id_idx").on(t.tenantId),
    index("professional_hours_professional_id_idx").on(t.professionalId),
    check("professional_hours_weekday_range", sql`${t.weekday} between 0 and 6`),
    check("professional_hours_interval_order", sql`${t.startsAt} < ${t.endsAt}`),
  ],
);

/** Categoria de serviços ("Cabelo e tratamentos"): agrupa a lista da página pública. */
export const serviceCategories = pgTable(
  "service_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("service_categories_tenant_id_idx").on(t.tenantId),
    unique("service_categories_tenant_id_id_unique").on(t.tenantId, t.id),
  ],
);

/** Modelos de ficha de anamnese do salão, com nome (cada serviço escolhe o seu). Validado em `server/anamnesis`. */
export const anamnesisTemplates = pgTable(
  "anamnesis_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    fields: jsonb("fields").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("anamnesis_templates_tenant_id_id_unique").on(t.tenantId, t.id),
    uniqueIndex("anamnesis_templates_tenant_name_idx").on(t.tenantId, sql`lower(${t.name})`),
    check("anamnesis_templates_name_check", sql`length(btrim(${t.name})) between 1 and 60`),
  ],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    description: text("description"),
    durationMin: integer("duration_min").notNull(),
    /** Intervalo de preparação depois do atendimento (bloqueia a agenda). */
    bufferAfterMin: integer("buffer_after_min").notNull().default(0),
    /** Preço em centavos. */
    priceCents: integer("price_cents").notNull(),
    visible: boolean("visible").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    /** Categoria opcional; sem ela o serviço aparece em "Outros serviços". */
    categoryId: uuid("category_id"),
    /** Modelo de ficha de anamnese que o cliente preenche ao agendar este serviço (opcional). */
    anamnesisTemplateId: uuid("anamnesis_template_id"),
    /** Com modelo: ligado, o cliente não agenda sem preencher; desligado, pode pular. */
    anamnesisRequired: boolean("anamnesis_required").notNull().default(false),
    archivedAt: timestamptz("archived_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "services_anamnesis_template_fk",
      columns: [t.tenantId, t.anamnesisTemplateId],
      foreignColumns: [anamnesisTemplates.tenantId, anamnesisTemplates.id],
    }),
    check("services_anamnesis_required_check", sql`${t.anamnesisRequired} = false or ${t.anamnesisTemplateId} is not null`),
    foreignKey({
      name: "services_category_fk",
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [serviceCategories.tenantId, serviceCategories.id],
    }),
    index("services_tenant_id_idx").on(t.tenantId),
    unique("services_tenant_id_id_unique").on(t.tenantId, t.id),
    check("services_duration_positive", sql`${t.durationMin} > 0`),
    check("services_price_non_negative", sql`${t.priceCents} >= 0`),
  ],
);

/** Quais serviços cada profissional executa. */
export const professionalServices = pgTable(
  "professional_services",
  {
    tenantId: tenantIdColumn(),
    professionalId: uuid("professional_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    /** Exceção de comissão (%) para este serviço; vence a do profissional. Nulo = usa a do profissional. */
    commissionPercent: smallint("commission_percent"),
  },
  (t) => [
    primaryKey({ columns: [t.professionalId, t.serviceId] }),
    check("professional_services_commission_check", sql`${t.commissionPercent} is null or ${t.commissionPercent} between 0 and 100`),
    foreignKey({
      name: "professional_services_professional_fk",
      columns: [t.tenantId, t.professionalId],
      foreignColumns: [professionals.tenantId, professionals.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "professional_services_service_fk",
      columns: [t.tenantId, t.serviceId],
      foreignColumns: [services.tenantId, services.id],
    }).onDelete("cascade"),
    index("professional_services_tenant_id_idx").on(t.tenantId),
    index("professional_services_service_id_idx").on(t.serviceId),
  ],
);

/** Bloqueio de agenda (folga, almoço...). `professionalId` nulo = estabelecimento todo. */
export const timeBlocks = pgTable(
  "time_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    /** Nulo = estabelecimento todo (a FK composta não é checada com MATCH SIMPLE). */
    professionalId: uuid("professional_id"),
    startsAt: timestamptz("starts_at").notNull(),
    endsAt: timestamptz("ends_at").notNull(),
    reason: text("reason"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "time_blocks_professional_fk",
      columns: [t.tenantId, t.professionalId],
      foreignColumns: [professionals.tenantId, professionals.id],
    }).onDelete("cascade"),
    index("time_blocks_tenant_starts_idx").on(t.tenantId, t.startsAt),
    check("time_blocks_interval_order", sql`${t.startsAt} < ${t.endsAt}`),
  ],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    /** Telefone normalizado (`55` + DDD + número). */
    phone: text("phone").notNull(),
    email: text("email"),
    notes: text("notes"),
    /** Aniversário: só dia e mês (sem ano, para guardar o mínimo de dado pessoal). Os dois juntos ou nenhum. */
    birthDay: smallint("birth_day"),
    birthMonth: smallint("birth_month"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "customers_birthday_check",
      sql`(${t.birthDay} is null and ${t.birthMonth} is null) or (${t.birthDay} is not null and ${t.birthMonth} is not null and ${t.birthDay} between 1 and 31 and ${t.birthMonth} between 1 and 12)`,
    ),
    unique("customers_tenant_phone_unique").on(t.tenantId, t.phone),
    unique("customers_tenant_id_id_unique").on(t.tenantId, t.id),
  ],
);

/**
 * Agendamento. A trava contra dupla reserva (`bookings_no_overlap`, EXCLUDE
 * USING gist) é criada na migração `0003_rls.sql`, pois o drizzle-kit não
 * expressa constraints de exclusão: o mesmo profissional não pode ter dois
 * agendamentos não cancelados com `[starts_at, blocked_until)` sobrepostos.
 */
export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    professionalId: uuid("professional_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    startsAt: timestamptz("starts_at").notNull(),
    /** Fim do atendimento. */
    endsAt: timestamptz("ends_at").notNull(),
    /** Fim do atendimento + buffer: até quando o profissional fica ocupado. */
    blockedUntil: timestamptz("blocked_until").notNull(),
    status: bookingStatus("status").notNull().default("scheduled"),
    source: bookingSource("source").notNull(),
    totalCents: integer("total_cents").notNull(),
    /** Valor realmente cobrado ao marcar "Atendido" (nulo = vale `total_cents`). */
    chargedCents: integer("charged_cents"),
    /** cash | pix | debit | credit | other (nulo = não informado). */
    paymentMethod: text("payment_method"),
    /** Quando foi marcado como atendido. */
    completedAt: timestamptz("completed_at"),
    /** Comissão do profissional calculada ao marcar "Atendido" (foto do momento). Nulo = não calculada. */
    commissionCents: integer("commission_cents"),
    /** Fechamento de comissão que já pagou esta reserva (uma reserva entra em um só). */
    commissionClosingId: uuid("commission_closing_id"),
    /** Hash do token do link de gerenciamento enviado ao cliente. */
    manageTokenHash: text("manage_token_hash"),
    notes: text("notes"),
    canceledAt: timestamptz("canceled_at"),
    confirmedViaWhatsappAt: timestamptz("confirmed_via_whatsapp_at"),
    canceledBy: canceledBy("canceled_by"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "bookings_professional_fk",
      columns: [t.tenantId, t.professionalId],
      foreignColumns: [professionals.tenantId, professionals.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "bookings_customer_fk",
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete("restrict"),
    unique("bookings_tenant_id_id_unique").on(t.tenantId, t.id),
    foreignKey({
      name: "bookings_commission_closing_fk",
      columns: [t.tenantId, t.commissionClosingId],
      foreignColumns: [commissionClosings.tenantId, commissionClosings.id],
    }).onDelete("restrict"),
    unique("bookings_manage_token_hash_unique").on(t.manageTokenHash),
    index("bookings_tenant_starts_idx").on(t.tenantId, t.startsAt),
    index("bookings_professional_starts_idx").on(t.professionalId, t.startsAt),
    index("bookings_customer_id_idx").on(t.customerId),
    check(
      "bookings_interval_order",
      sql`${t.startsAt} < ${t.endsAt} and ${t.endsAt} <= ${t.blockedUntil}`,
    ),
    check("bookings_charged_check", sql`${t.chargedCents} is null or ${t.chargedCents} >= 0`),
    check("bookings_commission_check", sql`${t.commissionCents} is null or ${t.commissionCents} >= 0`),
    check("bookings_payment_method_check", sql`${t.paymentMethod} is null or ${t.paymentMethod} in ('cash', 'pix', 'debit', 'credit', 'other')`),
  ],
);

/** Serviços de um agendamento (nome, duração e preço copiados no momento da reserva). */
export const bookingServices = pgTable(
  "booking_services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    bookingId: uuid("booking_id").notNull(),
    serviceId: uuid("service_id"),
    name: text("name").notNull(),
    durationMin: integer("duration_min").notNull(),
    priceCents: integer("price_cents").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    foreignKey({
      name: "booking_services_booking_fk",
      columns: [t.tenantId, t.bookingId],
      foreignColumns: [bookings.tenantId, bookings.id],
    }).onDelete("cascade"),
    // ATENÇÃO: em 0002_agenda.sql esta FK foi ajustada à mão para
    // `ON DELETE SET NULL (service_id)` (PostgreSQL 15+): o SET NULL padrão
    // do drizzle-kit anularia também `tenant_id` (NOT NULL). Se 0002 for
    // regerada, repita o ajuste.
    foreignKey({
      name: "booking_services_service_fk",
      columns: [t.tenantId, t.serviceId],
      foreignColumns: [services.tenantId, services.id],
    }).onDelete("set null"),
    index("booking_services_tenant_id_idx").on(t.tenantId),
    index("booking_services_booking_id_idx").on(t.bookingId),
  ],
);

/**
 * Convite para entrar na equipe. RLS `tenant_isolation` criada em
 * `0005_plano3.sql` (o drizzle-kit não expressa RLS).
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    /** Sempre em minúsculas (garantido por constraint). */
    email: text("email").notNull(),
    name: text("name").notNull(),
    role: invitationRole("role").notNull(),
    /** Nulo = sem vínculo com profissional (a FK composta não é checada com MATCH SIMPLE). */
    professionalId: uuid("professional_id"),
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamptz("expires_at").notNull(),
    acceptedAt: timestamptz("accepted_at"),
    revokedAt: timestamptz("revoked_at"),
    sentAt: timestamptz("sent_at").notNull().defaultNow(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    // ATENÇÃO: em 0004 esta FK foi ajustada à mão para
    // `ON DELETE SET NULL ("professional_id")` (PostgreSQL 15+): o SET NULL
    // padrão do drizzle-kit anularia também `tenant_id` (NOT NULL). Se 0004
    // for regerada, repita o ajuste (mesmo caso de booking_services_service_fk).
    foreignKey({
      name: "invitations_professional_fk",
      columns: [t.tenantId, t.professionalId],
      foreignColumns: [professionals.tenantId, professionals.id],
    }).onDelete("set null"),
    index("invitations_tenant_email_idx").on(t.tenantId, t.email),
    check("invitations_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
);

export type Plan = typeof plans.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type Tenant = typeof tenants.$inferSelect;
export type TenantLogo = typeof tenantLogos.$inferSelect;
export type BusinessHour = typeof businessHours.$inferSelect;
export type Professional = typeof professionals.$inferSelect;
export type ProfessionalHour = typeof professionalHours.$inferSelect;
export type Service = typeof services.$inferSelect;
export type NewService = typeof services.$inferInsert;
export type TimeBlock = typeof timeBlocks.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type NewBooking = typeof bookings.$inferInsert;
export type BookingService = typeof bookingServices.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Membership = typeof memberships.$inferSelect;
export type OauthAccount = typeof oauthAccounts.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type EmailToken = typeof emailTokens.$inferSelect;

/** Preferências de envio de notificações e lembretes por estabelecimento. */
export const tenantNotificationSettings = pgTable("tenant_notification_settings", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  bookingCreated: boolean("booking_created").notNull().default(false),
  reminderEve: boolean("reminder_eve").notNull().default(true),
  reminder2h: boolean("reminder_2h").notNull().default(false),
  rescheduled: boolean("rescheduled").notNull().default(true),
  canceled: boolean("canceled").notNull().default(true),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
});

/** Inscrições de dispositivos, sempre vinculadas a um usuário do estabelecimento. */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  userId: uuid("user_id").notNull(),
  endpointHash: text("endpoint_hash").notNull().unique(),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  /** O serviço de notificações recusou este aparelho (aviso expirado ou removido); o painel renova na próxima abertura. */
  staleAt: timestamptz("stale_at"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
}, (t) => [
  foreignKey({ name: "push_subscriptions_membership_fk", columns: [t.userId, t.tenantId], foreignColumns: [memberships.userId, memberships.tenantId] }).onDelete("cascade"),
  unique("push_subscriptions_tenant_id_id_unique").on(t.tenantId, t.id),
  index("push_subscriptions_tenant_user_idx").on(t.tenantId, t.userId),
]);

/** Eventos de agenda sem dados pessoais; processamento de push ainda desligado. */
export const pushEvents = pgTable("push_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  bookingId: uuid("booking_id").notNull(),
  eventType: text("event_type").notNull(),
  eventKey: text("event_key").notNull(),
  expandedAt: timestamptz("expanded_at"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
}, (t) => [
  foreignKey({ name: "push_events_booking_fk", columns: [t.tenantId, t.bookingId], foreignColumns: [bookings.tenantId, bookings.id] }).onDelete("cascade"),
  unique("push_events_identity_unique").on(t.tenantId, t.bookingId, t.eventType, t.eventKey),
  unique("push_events_tenant_id_id_unique").on(t.tenantId, t.id),
  check("push_events_type_check", sql`${t.eventType} in ('booking_created', 'booking_canceled', 'booking_rescheduled')`),
  check("push_events_key_length_check", sql`length(${t.eventKey}) between 1 and 160`),
]);

/** Uma reserva por evento e dispositivo, com falhas ambíguas para revisão. */
export const pushDeliveries = pgTable("push_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  eventId: uuid("event_id").notNull(),
  subscriptionId: uuid("subscription_id").notNull(),
  status: text("status").notNull().default("pending"),
  claimedAt: timestamptz("claimed_at"),
  expirationReason: text("expiration_reason"),
  subscriptionVersion: text("subscription_version"),
  completedAt: timestamptz("completed_at"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
}, (t) => [
  foreignKey({ name: "push_deliveries_event_fk", columns: [t.tenantId, t.eventId], foreignColumns: [pushEvents.tenantId, pushEvents.id] }).onDelete("cascade"),
  foreignKey({ name: "push_deliveries_subscription_fk", columns: [t.tenantId, t.subscriptionId], foreignColumns: [pushSubscriptions.tenantId, pushSubscriptions.id] }).onDelete("cascade"),
  unique("push_deliveries_event_subscription_unique").on(t.eventId, t.subscriptionId),
  index("push_deliveries_status_created_idx").on(t.status, t.createdAt),
  check("push_deliveries_status_check", sql`${t.status} in ('pending', 'processing', 'sent', 'expired', 'uncertain')`),
  check("push_deliveries_expiration_reason_check", sql`${t.expirationReason} is null or ${t.expirationReason} in ('event_old', 'subscription_gone')`),
]);

/** Histórico e auditoria de mensagens e lembretes enviados/recebidos via WhatsApp. */
export const whatsappMessages = pgTable(
  "whatsapp_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    bookingId: uuid("booking_id"),
    queueId: uuid("queue_id"),
    direction: text("direction").notNull().default("outbound"),
    templateType: whatsappTemplateType("template_type"),
    recipientPhone: text("recipient_phone").notNull(),
    recipientName: text("recipient_name"),
    wamId: text("wam_id").unique(),
    status: whatsappMessageStatus("status").notNull().default("queued"),
    failureCode: text("failure_code"),
    failureReason: text("failure_reason"),
    sentAt: timestamptz("sent_at"),
    deliveredAt: timestamptz("delivered_at"),
    readAt: timestamptz("read_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "whatsapp_messages_booking_fk",
      columns: [t.tenantId, t.bookingId],
      foreignColumns: [bookings.tenantId, bookings.id],
    }).onDelete("set null"),
    foreignKey({ name: "whatsapp_messages_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [whatsappQueue.tenantId, whatsappQueue.id] }).onDelete("set null"),
    index("whatsapp_messages_tenant_created_idx").on(t.tenantId, t.createdAt),
    index("whatsapp_messages_wam_id_idx").on(t.wamId),
    index("whatsapp_messages_phone_created_idx").on(t.recipientPhone, t.createdAt),
    check("whatsapp_messages_direction_check", sql`${t.direction} in ('outbound', 'inbound')`),
  ],
);

/** Fila transacional de disparos de WhatsApp com agendamento e idempotência. */
export const whatsappQueue = pgTable(
  "whatsapp_queue",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    bookingId: uuid("booking_id").notNull(),
    templateType: whatsappTemplateType("template_type").notNull(),
    /** Identifica o evento de negócio; reenvios do mesmo evento usam a mesma chave. */
    eventKey: text("event_key").notNull(),
    scheduledFor: timestamptz("scheduled_for").notNull(),
    attempts: integer("attempts").notNull().default(0),
    lockedUntil: timestamptz("locked_until"),
    processedAt: timestamptz("processed_at"),
    errorMessage: text("error_message"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "whatsapp_queue_booking_fk",
      columns: [t.tenantId, t.bookingId],
      foreignColumns: [bookings.tenantId, bookings.id],
    }).onDelete("cascade"),
    unique("whatsapp_queue_tenant_booking_template_event_unique").on(
      t.tenantId,
      t.bookingId,
      t.templateType,
      t.eventKey,
    ),
    unique("whatsapp_queue_tenant_id_id_unique").on(t.tenantId, t.id),
    index("whatsapp_queue_due_idx").on(t.scheduledFor, t.processedAt, t.lockedUntil),
  ],
);

export type TenantNotificationSettings = typeof tenantNotificationSettings.$inferSelect;
export type NewTenantNotificationSettings = typeof tenantNotificationSettings.$inferInsert;
export type WhatsappMessage = typeof whatsappMessages.$inferSelect;
export type NewWhatsappMessage = typeof whatsappMessages.$inferInsert;
export type WhatsappQueueItem = typeof whatsappQueue.$inferSelect;
export type NewWhatsappQueueItem = typeof whatsappQueue.$inferInsert;

/** Links adicionais de gestão para notificações; somente o hash é persistido. */
export const bookingManageTokens = pgTable("booking_manage_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  tenantId: tenantIdColumn(),
  bookingId: uuid("booking_id").notNull(),
  expiresAt: timestamptz("expires_at").notNull(),
}, (t) => [
  foreignKey({ name: "booking_manage_tokens_booking_fk", columns: [t.tenantId, t.bookingId], foreignColumns: [bookings.tenantId, bookings.id] }).onDelete("cascade"),
  index("booking_manage_tokens_booking_idx").on(t.tenantId, t.bookingId),
]);

/** Registro global de IDs da Meta; não contém telefone nem conteúdo da mensagem. */
export const whatsappInboundEvents = pgTable("whatsapp_inbound_events", {
  id: text("id").primaryKey(),
  state: text("state").notNull().default("processing"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  claimedAt: timestamptz("claimed_at").notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(1),
  /** Conteúdo cifrado temporário para recuperação; removido ao concluir. */
  payloadEncrypted: text("payload_encrypted"),
  completedAt: timestamptz("completed_at"),
}, (t) => [check("whatsapp_inbound_event_state_check", sql`${t.state} in ('processing', 'completed', 'uncertain')`)]);

/** Fila global de sinais do provedor; dados de pagamento são obtidos na API. */
export const billingWebhookEvents = pgTable("billing_webhook_events", {
  requestId: text("request_id").primaryKey(),
  /** Quem enviou o aviso (o id do aviso só é único dentro de cada provedor). */
  provider: text("provider").notNull().default("mercadopago"),
  resourceId: text("resource_id").notNull(),
  topic: text("topic").notNull(),
  receivedAt: timestamptz("received_at").notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamptz("next_attempt_at"),
  processedAt: timestamptz("processed_at"),
}, (t) => [
  index("billing_webhook_events_pending_idx").on(t.processedAt, t.receivedAt),
  uniqueIndex("billing_webhook_events_provider_request_unique").on(t.provider, t.requestId),
  check("billing_webhook_events_provider_check", sql`${t.provider} in ('mercadopago', 'stripe')`),
  check("billing_webhook_events_topic_check", sql`${t.topic} in ('payment', 'subscription_preapproval', 'subscription_authorized_payment', 'stripe_event')`),
]);

/**
 * Preço combinado (admin) ou cupom resgatado: o desconto de um estabelecimento. Só um fica `active` por
 * estabelecimento. A cobrança nunca lê isto direto: `effectivePrice` calcula o valor e ele é gravado como
 * foto em `billing_subscriptions.price_cents` / `billing_charges.amount_cents`, que é o que se confere.
 */
export const billingDiscounts = pgTable("billing_discounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  /** `admin` (preço combinado) ou `coupon` (resgatado pelo dono; entra no 10B). */
  source: text("source").notNull(),
  /** Cupom que originou o desconto (a chave estrangeira entra com a tabela de cupons, no 10B). */
  couponId: uuid("coupon_id"),
  /** `fixed_price` (valor em centavos, só para um plano) ou `percent` (1 a 90). */
  kind: text("kind").notNull(),
  value: integer("value").notNull(),
  planId: uuid("plan_id").references(() => plans.id, { onDelete: "restrict" }),
  /** Quantas cobranças têm desconto (1 a 36); nulo quando o admin escolheu uma data de fim. */
  months: integer("months"),
  /** Início do período da 1ª cobrança com desconto; preenchido quando ela é paga. */
  firstChargeAt: timestamptz("first_charge_at"),
  endsAt: timestamptz("ends_at"),
  /** Reserva do e-mail "o preço combinado termina em breve": um por desconto, nunca repetido sozinho. */
  endingNoticeAt: timestamptz("ending_notice_at"),
  status: text("status").notNull().default("active"),
  reason: text("reason").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  endedAt: timestamptz("ended_at"),
  /** `expired` | `revoked` | `plan_changed` | `replaced`. */
  endedReason: text("ended_reason"),
}, (t) => [
  unique("billing_discounts_tenant_id_id_unique").on(t.tenantId, t.id),
  index("billing_discounts_tenant_idx").on(t.tenantId, t.createdAt),
  // Um desconto ativo por estabelecimento, à prova de corrida.
  uniqueIndex("billing_discounts_one_active_idx").on(t.tenantId).where(sql`${t.status} = 'active'`),
  check("billing_discounts_source_check", sql`${t.source} in ('admin', 'coupon')`),
  check("billing_discounts_kind_check", sql`${t.kind} in ('fixed_price', 'percent')`),
  check("billing_discounts_status_check", sql`${t.status} in ('active', 'ended', 'revoked')`),
  check("billing_discounts_value_check", sql`${t.value} > 0 and (${t.kind} <> 'percent' or ${t.value} <= 90)`),
  check("billing_discounts_fixed_plan_check", sql`${t.kind} <> 'fixed_price' or ${t.planId} is not null`),
  check("billing_discounts_months_check", sql`${t.months} is null or (${t.months} between 1 and 36)`),
  check("billing_discounts_duration_check", sql`${t.months} is not null or ${t.endsAt} is not null`),
  check("billing_discounts_ended_reason_check", sql`${t.endedReason} is null or ${t.endedReason} in ('expired', 'revoked', 'plan_changed', 'replaced')`),
]);

/** Assinaturas vinculadas a um estabelecimento, sem armazenar dados de cartão. */
export const billingSubscriptions = pgTable("billing_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  planId: uuid("plan_id").notNull().references(() => plans.id, { onDelete: "restrict" }),
  /** Provedor em que esta assinatura nasceu; renovação, cancelamento e troca de plano sempre usam este. */
  provider: text("provider").notNull().default("mercadopago"),
  providerId: text("provider_id").unique(),
  /** Cliente no provedor (Stripe `cus_…`); a Mercado Pago não usa. */
  providerCustomerId: text("provider_customer_id"),
  providerStatus: text("provider_status").notNull().default("pending"),
  checkoutUrl: text("checkout_url"),
  priceCents: integer("price_cents"),
  providerUpdatedAt: timestamptz("provider_updated_at"),
  /** Cancelada: até quando o período já pago dá acesso (depois disso o estabelecimento deixa de poder agendar). */
  accessUntil: timestamptz("access_until"),
  /** Troca de plano marcada para o próximo ciclo (downgrade); some quando aplicada ou desfeita. */
  scheduledPlanId: uuid("scheduled_plan_id").references(() => plans.id, { onDelete: "set null" }),
  /** Desconto que gerou o valor guardado em `priceCents` (só rastreio; nenhuma conferência depende dele). */
  discountId: uuid("discount_id").references(() => billingDiscounts.id, { onDelete: "set null" }),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
}, (t) => [
  unique("billing_subscriptions_tenant_id_id_unique").on(t.tenantId, t.id),
  index("billing_subscriptions_tenant_idx").on(t.tenantId, t.createdAt),
  check("billing_subscriptions_provider_check", sql`${t.provider} in ('mercadopago', 'stripe')`),
]);

/** Reserva idempotente de aviso; resultados incertos não são reenviados automaticamente. */
export const billingNotices = pgTable("billing_notices", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  pastDueAt: timestamptz("past_due_at").notNull(),
  state: text("state").notNull().default("sending"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  completedAt: timestamptz("completed_at"),
}, (t) => [
  unique("billing_notices_tenant_due_unique").on(t.tenantId, t.pastDueAt),
  check("billing_notices_state_check", sql`${t.state} in ('sending', 'sent', 'uncertain')`),
]);

/** Reserva idempotente dos e-mails de fim do teste (um por tipo e estabelecimento); resultado incerto não reenvia. */
export const trialNotices = pgTable("trial_notices", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  kind: text("kind").notNull(),
  state: text("state").notNull().default("sending"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  completedAt: timestamptz("completed_at"),
}, (t) => [
  unique("trial_notices_tenant_kind_unique").on(t.tenantId, t.kind),
  check("trial_notices_kind_check", sql`${t.kind} in ('ending', 'ended')`),
  check("trial_notices_state_check", sql`${t.state} in ('sending', 'sent', 'uncertain')`),
]);

/** Faturas identificadas pelo provedor, sempre vinculadas à assinatura do mesmo tenant. */
export const billingInvoices = pgTable("billing_invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  subscriptionId: uuid("subscription_id").notNull(),
  providerId: text("provider_id").notNull().unique(),
  paymentId: text("payment_id").unique(),
  providerStatus: text("provider_status").notNull(),
  amountCents: integer("amount_cents").notNull(),
  dueAt: timestamptz("due_at"),
  paidAt: timestamptz("paid_at"),
  providerUpdatedAt: timestamptz("provider_updated_at"),
  invoiceUpdatedAt: timestamptz("invoice_updated_at"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
}, (t) => [
  foreignKey({ name: "billing_invoices_subscription_fk", columns: [t.tenantId, t.subscriptionId], foreignColumns: [billingSubscriptions.tenantId, billingSubscriptions.id] }).onDelete("restrict"),
  unique("billing_invoices_tenant_id_id_unique").on(t.tenantId, t.id),
  index("billing_invoices_tenant_idx").on(t.tenantId, t.createdAt),
  check("billing_invoices_amount_check", sql`${t.amountCents} >= 0`),
]);

/** Vínculo confirmado na fatura do provedor, não comprova pagamento aprovado. */
export const billingInvoicePaymentLinks = pgTable("billing_invoice_payment_links", {
  paymentId: text("payment_id").primaryKey(),
  tenantId: tenantIdColumn(),
  invoiceId: uuid("invoice_id").notNull(),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
}, (t) => [
  foreignKey({ name: "billing_invoice_payment_links_invoice_fk", columns: [t.tenantId, t.invoiceId], foreignColumns: [billingInvoices.tenantId, billingInvoices.id] }).onDelete("cascade"),
  index("billing_invoice_payment_links_invoice_idx").on(t.tenantId, t.invoiceId),
]);

/** Uma fatura pode ter várias tentativas, identificadas de forma única pelo provedor. */
export const billingPaymentAttempts = pgTable("billing_payment_attempts", {
  paymentId: text("payment_id").primaryKey(),
  tenantId: tenantIdColumn(),
  invoiceId: uuid("invoice_id").notNull(),
  status: text("status").notNull(),
  providerUpdatedAt: timestamptz("provider_updated_at").notNull(),
  paidAt: timestamptz("paid_at"),
}, (t) => [
  foreignKey({ name: "billing_payment_attempts_invoice_fk", columns: [t.tenantId, t.invoiceId], foreignColumns: [billingInvoices.tenantId, billingInvoices.id] }).onDelete("cascade"),
  index("billing_payment_attempts_invoice_idx").on(t.tenantId, t.invoiceId),
]);



/** Cobranças avulsas do plano (Pix ou boleto): um QR code ou boleto por mês de acesso. */
export const billingCharges = pgTable("billing_charges", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  planId: uuid("plan_id").notNull().references(() => plans.id, { onDelete: "restrict" }),
  /** Provedor em que a cobrança foi criada; a conciliação usa sempre este. */
  provider: text("provider").notNull().default("mercadopago"),
  method: text("method").notNull(),
  amountCents: integer("amount_cents").notNull(),
  /** `creating` e `uncertain` cobrem a criação no provedor (um tempo esgotado pode ter criado o pagamento). */
  status: text("status").notNull().default("creating"),
  providerPaymentId: text("provider_payment_id").unique(),
  qrCode: text("qr_code"),
  qrCodeBase64: text("qr_code_base64"),
  ticketUrl: text("ticket_url"),
  barcode: text("barcode"),
  expiresAt: timestamptz("expires_at"),
  providerUpdatedAt: timestamptz("provider_updated_at"),
  paidAt: timestamptz("paid_at"),
  /** Mês de acesso que este pagamento compra (preenchido ao aprovar). */
  periodStart: timestamptz("period_start"),
  periodEnd: timestamptz("period_end"),
  /** Desconto que gerou o valor desta cobrança (só rastreio). */
  discountId: uuid("discount_id").references(() => billingDiscounts.id, { onDelete: "set null" }),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
}, (t) => [
  unique("billing_charges_tenant_id_id_unique").on(t.tenantId, t.id),
  index("billing_charges_tenant_idx").on(t.tenantId, t.createdAt),
  check("billing_charges_method_check", sql`${t.method} in ('pix', 'boleto')`),
  check("billing_charges_provider_check", sql`${t.provider} in ('mercadopago', 'stripe')`),
  check("billing_charges_status_check", sql`${t.status} in ('creating', 'uncertain', 'pending', 'approved', 'expired', 'cancelled', 'refunded', 'charged_back')`),
  check("billing_charges_amount_check", sql`${t.amountCents} > 0`),
  // Uma cobrança em aberto por estabelecimento.
  uniqueIndex("billing_charges_one_open_idx").on(t.tenantId).where(sql`${t.status} in ('creating', 'uncertain', 'pending')`),
]);

/** Reserva idempotente do aviso "seu plano vence em breve" (um por estabelecimento e fim de período pago). */
export const billingRenewalNotices = pgTable("billing_renewal_notices", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  periodEnd: timestamptz("period_end").notNull(),
  state: text("state").notNull().default("sending"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  completedAt: timestamptz("completed_at"),
}, (t) => [
  unique("billing_renewal_notices_tenant_period_unique").on(t.tenantId, t.periodEnd),
  check("billing_renewal_notices_state_check", sql`${t.state} in ('sending', 'sent', 'uncertain')`),
]);

/**
 * Provedor padrão de cada forma de pagamento para NOVAS contratações e cobranças (uma linha por forma).
 * Mudar aqui nunca mexe no que já existe: cada assinatura e cobrança guarda o seu próprio `provider`.
 * Tabela global (sem estabelecimento): só a conexão da plataforma lê e grava.
 */
export const paymentGatewaySettings = pgTable("payment_gateway_settings", {
  method: text("method").primaryKey(),
  provider: text("provider").notNull().default("mercadopago"),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [
  check("payment_gateway_settings_method_check", sql`${t.method} in ('card', 'pix', 'boleto')`),
  check("payment_gateway_settings_provider_check", sql`${t.provider} in ('mercadopago', 'stripe')`),
]);

/**
 * Registro, sem dados pessoais, do que a cobrança de um estabelecimento tinha ao ser excluído
 * (identificadores no provedor e valores pagos). Serve a dois fins: (1) os avisos que o Mercado Pago e a
 * Stripe ainda enviam depois da exclusão (ex.: o cancelamento feito por ela) são reconhecidos e
 * ignorados, em vez de falhar para sempre; (2) guarda o histórico de pagamentos recebidos
 * (`invoice` e `charge` com `paid_at`) para conferência e prazo legal. `tenant_ref` é o id antigo do
 * estabelecimento, sem chave estrangeira. Tabela global: só a conexão da plataforma lê e grava.
 */
export const deletedTenantBilling = pgTable("deleted_tenant_billing", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantRef: uuid("tenant_ref").notNull(),
  provider: text("provider").notNull(),
  kind: text("kind").notNull(),
  resourceId: text("resource_id").notNull(),
  /** Só em `invoice` e `charge` pagos; `payment` e `subscription` são só marcadores. */
  amountCents: integer("amount_cents"),
  paidAt: timestamptz("paid_at"),
  deletedAt: timestamptz("deleted_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("deleted_tenant_billing_unique").on(t.provider, t.kind, t.resourceId),
  index("deleted_tenant_billing_resource_idx").on(t.provider, t.resourceId),
  index("deleted_tenant_billing_paid_idx").on(t.paidAt),
  check("deleted_tenant_billing_provider_check", sql`${t.provider} in ('mercadopago', 'stripe')`),
  check("deleted_tenant_billing_kind_check", sql`${t.kind} in ('subscription', 'invoice', 'payment', 'charge')`),
]);

/**
 * Conexão de uma pessoa (dono, recepção ou profissional) com o Google Agenda. O token de renovação fica
 * cifrado. Dono e recepção recebem os agendamentos de todos; profissional, só os dele (decidido na hora de
 * sincronizar, pelo papel atual). Tabela só do servidor: a conexão da aplicação com papel restrito não a lê.
 */
export const googleCalendarConnections = pgTable("google_calendar_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** E-mail da conta Google, só para mostrar na tela. */
  googleEmail: text("google_email").notNull(),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  /** Agenda secundária criada pelo app ("Eneven Agenda"). */
  calendarId: text("calendar_id").notNull(),
  calendarName: text("calendar_name").notNull(),
  /** Desligado pela pessoa: nada é enviado, mas a conexão e o histórico ficam. */
  enabled: boolean("enabled").notNull().default(true),
  /** `needs_reconnect`: o Google recusou o token (acesso retirado ou vencido). */
  status: text("status").notNull().default("active"),
  lastError: text("last_error"),
  /** Nulo até a primeira carga (agendamentos futuros); depois, até onde as mudanças já foram lidas. */
  cursor: timestamptz("cursor"),
  lastSyncedAt: timestamptz("last_synced_at"),
  failures: integer("failures").notNull().default(0),
  nextAttemptAt: timestamptz("next_attempt_at"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
}, (t) => [
  unique("google_calendar_connections_tenant_user_unique").on(t.tenantId, t.userId),
  index("google_calendar_connections_sync_idx").on(t.enabled, t.status),
  check("google_calendar_connections_status_check", sql`${t.status} in ('active', 'needs_reconnect')`),
]);

/** Qual evento do Google corresponde a qual agendamento, e até que versão do agendamento ele reflete. */
export const googleCalendarEvents = pgTable("google_calendar_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  connectionId: uuid("connection_id").notNull().references(() => googleCalendarConnections.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").notNull(),
  googleEventId: text("google_event_id").notNull(),
  /** `bookings.updated_at` da versão já enviada; versão igual ou mais nova no Google = nada a fazer. */
  syncedUpdatedAt: timestamptz("synced_updated_at").notNull(),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
}, (t) => [
  unique("google_calendar_events_connection_booking_unique").on(t.connectionId, t.bookingId),
  index("google_calendar_events_booking_idx").on(t.tenantId, t.bookingId),
]);

/**
 * Conta do Mercado Pago do estabelecimento para receber o sinal dos agendamentos (OAuth: o dinheiro cai direto
 * na conta do dono; a Eneven só cria cobranças com o token autorizado). Tokens cifrados. Tabela só do servidor:
 * a conexão da aplicação com papel restrito não a lê.
 */
export const depositAccounts = pgTable("deposit_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  provider: text("provider").notNull().default("mercado_pago"),
  /** Id do usuário no Mercado Pago: reconectar com outra conta troca a conta que recebe. */
  providerUserId: text("provider_user_id").notNull(),
  /** Só para mostrar ao dono qual conta recebe. */
  accountEmail: text("account_email"),
  accountNickname: text("account_nickname"),
  accessTokenEnc: text("access_token_enc").notNull(),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  tokenExpiresAt: timestamptz("token_expires_at").notNull(),
  liveMode: boolean("live_mode").notNull().default(false),
  /** `needs_reconnect`: o Mercado Pago recusou a credencial (acesso retirado ou vencido). */
  status: text("status").notNull().default("active"),
  lastError: text("last_error"),
  connectedByUserId: uuid("connected_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
}, (t) => [
  unique("deposit_accounts_tenant_unique").on(t.tenantId),
  check("deposit_accounts_provider_check", sql`${t.provider} in ('mercado_pago')`),
  check("deposit_accounts_status_check", sql`${t.status} in ('active', 'needs_reconnect')`),
]);

/**
 * Regra do sinal por estabelecimento. Desligado por padrão; só liga com a conta do Mercado Pago conectada.
 * Valor fixo (centavos) ou percentual do total do agendamento, à escolha do dono.
 */
export const depositSettings = pgTable("deposit_settings", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  amountType: text("amount_type").notNull().default("percent"),
  fixedCents: integer("fixed_cents"),
  percent: smallint("percent"),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
}, (t) => [
  check("deposit_settings_amount_type_check", sql`${t.amountType} in ('fixed', 'percent')`),
  check("deposit_settings_fixed_check", sql`${t.fixedCents} is null or ${t.fixedCents} between 100 and 1000000`),
  check("deposit_settings_percent_check", sql`${t.percent} is null or ${t.percent} between 1 and 100`),
  check("deposit_settings_amount_present", sql`(${t.amountType} = 'fixed' and ${t.fixedCents} is not null) or (${t.amountType} = 'percent' and ${t.percent} is not null)`),
]);

/**
 * Sinal de um agendamento feito pela página pública. Nasce `pending` junto com o agendamento
 * (`awaiting_deposit`). Só o pagamento conferido na API do Mercado Pago o aprova. Os dados do Pix (copia e
 * cola, QR) e o link do cartão ficam aqui para a página de pagamento.
 */
export const bookingDeposits = pgTable("booking_deposits", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantIdColumn(),
  bookingId: uuid("booking_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  /** pending | approved | expired (prazo vencido, horário liberado) | canceled (desistiu/cancelado) | paid_after_cancel */
  status: text("status").notNull().default("pending"),
  expiresAt: timestamptz("expires_at").notNull(),
  /** Conta do Mercado Pago que recebe (id do usuário), fixada na criação. */
  providerUserId: text("provider_user_id").notNull(),
  pixPaymentId: text("pix_payment_id"),
  pixQrCode: text("pix_qr_code"),
  pixQrBase64: text("pix_qr_base64"),
  cardPreferenceId: text("card_preference_id"),
  cardCheckoutUrl: text("card_checkout_url"),
  /** Erro ao gerar as cobranças (a página oferece tentar de novo). */
  chargeError: text("charge_error"),
  paidPaymentId: text("paid_payment_id"),
  paidMethod: text("paid_method"),
  paidAt: timestamptz("paid_at"),
  /** Última conferência no Mercado Pago (limita consultas da página) e próxima tentativa da expiração. */
  checkedAt: timestamptz("checked_at"),
  nextCheckAt: timestamptz("next_check_at"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
}, (t) => [
  unique("booking_deposits_booking_unique").on(t.bookingId),
  foreignKey({
    name: "booking_deposits_booking_fk",
    columns: [t.tenantId, t.bookingId],
    foreignColumns: [bookings.tenantId, bookings.id],
  }).onDelete("cascade"),
  index("booking_deposits_pending_idx").on(t.status, t.expiresAt),
  check("booking_deposits_status_check", sql`${t.status} in ('pending', 'approved', 'expired', 'canceled', 'paid_after_cancel')`),
  check("booking_deposits_amount_check", sql`${t.amountCents} >= 100`),
]);


/**
 * Módulos financeiros por estabelecimento (uma linha por salão). Tudo nasce desligado: quem não usa continua
 * marcando "Atendido" com um toque. `payments_enabled` pede valor cobrado e forma de pagamento ao atender;
 * `commissions_enabled` também calcula a comissão (e implica pedir o valor).
 */
export const financeSettings = pgTable("finance_settings", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  paymentsEnabled: boolean("payments_enabled").notNull().default(false),
  commissionsEnabled: boolean("commissions_enabled").notNull().default(false),
  /** Despesas do salão e resumo financeiro mensal. */
  expensesEnabled: boolean("expenses_enabled").notNull().default(false),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
});

/** Fechamento de comissão de um profissional num período: as reservas incluídas apontam para ele. */
export const commissionClosings = pgTable(
  "commission_closings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    professionalId: uuid("professional_id").notNull(),
    /** Dias locais do salão, inclusive nas duas pontas. */
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    bookingsCount: integer("bookings_count").notNull(),
    grossCents: integer("gross_cents").notNull(),
    commissionCents: integer("commission_cents").notNull(),
    advancesCents: integer("advances_cents").notNull().default(0),
    netCents: integer("net_cents").notNull(),
    paidAt: timestamptz("paid_at").notNull().defaultNow(),
    paidMethod: text("paid_method"),
    note: text("note"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "commission_closings_professional_fk",
      columns: [t.tenantId, t.professionalId],
      foreignColumns: [professionals.tenantId, professionals.id],
    }).onDelete("restrict"),
    unique("commission_closings_tenant_id_id_unique").on(t.tenantId, t.id),
    index("commission_closings_tenant_period_idx").on(t.tenantId, t.periodEnd),
    check("commission_closings_period_check", sql`${t.periodStart} <= ${t.periodEnd}`),
    check("commission_closings_amounts_check", sql`${t.grossCents} >= 0 and ${t.commissionCents} >= 0 and ${t.advancesCents} >= 0`),
  ],
);

/** Vale (adiantamento) dado ao profissional; entra no fechamento seguinte como desconto. */
export const commissionAdvances = pgTable(
  "commission_advances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    professionalId: uuid("professional_id").notNull(),
    amountCents: integer("amount_cents").notNull(),
    date: date("date").notNull(),
    note: text("note"),
    /** Preenchido quando o vale é descontado num fechamento. */
    closingId: uuid("closing_id"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "commission_advances_professional_fk",
      columns: [t.tenantId, t.professionalId],
      foreignColumns: [professionals.tenantId, professionals.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "commission_advances_closing_fk",
      columns: [t.tenantId, t.closingId],
      foreignColumns: [commissionClosings.tenantId, commissionClosings.id],
    }).onDelete("set null"),
    index("commission_advances_tenant_prof_idx").on(t.tenantId, t.professionalId),
    check("commission_advances_amount_check", sql`${t.amountCents} > 0`),
  ],
);


/** Categorias fixas das despesas (v1). */
export const EXPENSE_CATEGORIES = ["rent", "utilities", "supplies", "marketing", "taxes", "payroll", "other"] as const;

/** Despesa lançada pelo proprietário. Sem anexos (evita disco e backup). */
export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    description: text("description").notNull(),
    /** rent | utilities | supplies | marketing | taxes | payroll | other */
    category: text("category").notNull(),
    amountCents: integer("amount_cents").notNull(),
    /** Dia local do salão. */
    expenseDate: date("expense_date").notNull(),
    note: text("note"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("expenses_tenant_date_idx").on(t.tenantId, t.expenseDate),
    check("expenses_amount_check", sql`${t.amountCents} > 0`),
    check("expenses_category_check", sql`${t.category} in ('rent', 'utilities', 'supplies', 'marketing', 'taxes', 'payroll', 'other')`),
    check("expenses_description_check", sql`length(btrim(${t.description})) between 1 and 120`),
  ],
);

/** Ficha de anamnese: interruptor e modelo de campos do salão (validado em `server/anamnesis`). */
export const anamnesisSettings = pgTable("anamnesis_settings", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  fields: jsonb("fields").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
});

/** Ficha de anamnese de um cliente (uma por cliente). As respostas guardam o rótulo da época. Dado de saúde. */
export const anamnesisRecords = pgTable(
  "anamnesis_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    customerId: uuid("customer_id").notNull(),
    answers: jsonb("answers").$type<unknown[]>().notNull(),
    consentAt: timestamptz("consent_at").notNull(),
    filledByUserId: uuid("filled_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("anamnesis_records_customer_unique").on(t.tenantId, t.customerId),
    foreignKey({
      name: "anamnesis_records_customer_fk",
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete("cascade"),
  ],
);

/**
 * Respostas da ficha de anamnese enviadas pelo cliente ao agendar (uma por agendamento). Ficam presas ao
 * agendamento; só vão para a ficha do cliente direto quando o cliente foi criado por este agendamento.
 * Dado de saúde.
 */
export const bookingAnamnesis = pgTable(
  "booking_anamnesis",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantIdColumn(),
    bookingId: uuid("booking_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    answers: jsonb("answers").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
    skipped: boolean("skipped").notNull().default(false),
    consentAt: timestamptz("consent_at"),
    importedAt: timestamptz("imported_at"),
    importedByUserId: uuid("imported_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("booking_anamnesis_booking_unique").on(t.bookingId),
    index("booking_anamnesis_customer_idx").on(t.tenantId, t.customerId),
    foreignKey({
      name: "booking_anamnesis_booking_fk",
      columns: [t.tenantId, t.bookingId],
      foreignColumns: [bookings.tenantId, bookings.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "booking_anamnesis_customer_fk",
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete("cascade"),
    check("booking_anamnesis_skipped_check", sql`${t.skipped} = false or (${t.consentAt} is null and ${t.answers} = '[]'::jsonb)`),
  ],
);
