import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { bookingServices, bookings, customers, professionals, tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import { customerMatch } from "@/server/agenda/customer-search";
import { staffProfessionalId, type PanelActor } from "@/server/agenda/panel-ops";
import { localDateOf } from "@/server/agenda/time";
import { withTenant, type TenantTx } from "@/server/tenant-db";
import { birthdayOffset, type BirthdayWindow } from "./birthday";
import { ClientError } from "./errors";

export type ClientFilter = "all" | "upcoming" | "lapsed";
export type BookingStatus = (typeof bookings.$inferSelect)["status"];

export const LAPSED_DAYS = 60;
export const CLIENTS_PAGE_SIZE = 50;
const HISTORY_LIMIT = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

export type ClientListItem = {
  id: string;
  name: string;
  phone: string;
  /** Atendimentos concluídos. */
  visits: number;
  /** Soma dos atendimentos concluídos, em centavos. `null` para `staff` (sem receita). */
  totalCents: number | null;
  noShows: number;
  lastVisitAt: Date | null;
  nextBookingAt: Date | null;
};

export type ClientProfile = ClientListItem & {
  email: string | null;
  notes: string | null;
  birthDay: number | null;
  birthMonth: number | null;
  createdAt: Date;
  returnEveryDays: number | null;
  history: Array<{
    bookingId: string;
    startsAt: Date;
    services: string[];
    professionalName: string;
    status: BookingStatus;
    totalCents: number;
  }>;
  historyTotal: number;
};

const notFound = () => new ClientError("not_found");

/**
 * Agregados por cliente numa única consulta (`group by customer_id`).
 * Canceladas ficam fora de tudo; só `completed` conta visita/receita/última
 * visita, `scheduled|confirmed` futuros dão o próximo horário. Com `own`
 * (staff), só os agendamentos daquele profissional entram, e quem não tem
 * nenhum nem aparece no resultado.
 */
function bookingAggregates(tx: TenantTx, tenantId: string, own: string | null, now: Date, customerId?: string) {
  const nowSql = sql`${now.toISOString()}::timestamptz`;
  return tx
    .select({
      customerId: bookings.customerId,
      visits: sql<number>`count(*) filter (where ${bookings.status} = 'completed')`.mapWith(Number).as("visits"),
      totalCents: sql<number>`coalesce(sum(coalesce(${bookings.chargedCents}, ${bookings.totalCents})) filter (where ${bookings.status} = 'completed'), 0)`
        .mapWith(Number)
        .as("total_cents"),
      noShows: sql<number>`count(*) filter (where ${bookings.status} = 'no_show')`.mapWith(Number).as("no_shows"),
      lastVisitAt: sql<Date | null>`max(${bookings.startsAt}) filter (where ${bookings.status} = 'completed')`
        .mapWith(bookings.startsAt)
        .as("last_visit_at"),
      nextBookingAt: sql<Date | null>`min(${bookings.startsAt}) filter (where ${bookings.status} in ('scheduled', 'confirmed') and ${bookings.startsAt} >= ${nowSql})`
        .mapWith(bookings.startsAt)
        .as("next_booking_at"),
    })
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        own ? eq(bookings.professionalId, own) : undefined,
        customerId ? eq(bookings.customerId, customerId) : undefined,
      ),
    )
    .groupBy(bookings.customerId)
    .as("agg");
}

type Agg = ReturnType<typeof bookingAggregates>;

function toListItem(
  row: {
    id: string;
    name: string;
    phone: string;
    visits: number | null;
    totalCents: number | null;
    noShows: number | null;
    lastVisitAt: Date | null;
    nextBookingAt: Date | null;
  },
  revenue: boolean,
): ClientListItem {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    visits: row.visits ?? 0,
    totalCents: revenue ? (row.totalCents ?? 0) : null,
    noShows: row.noShows ?? 0,
    lastVisitAt: row.lastVisitAt,
    nextBookingAt: row.nextBookingAt,
  };
}

const aggFields = (agg: Agg) => ({
  visits: agg.visits,
  totalCents: agg.totalCents,
  noShows: agg.noShows,
  lastVisitAt: agg.lastVisitAt,
  nextBookingAt: agg.nextBookingAt,
});

export async function listClients(
  db: Db,
  actor: PanelActor,
  /** `pages`: quantas páginas seguidas devolver a partir de `page` ("Carregar mais" soma páginas numa consulta só). */
  input: { query?: string; filter: ClientFilter; page: number; pages?: number; now?: Date },
): Promise<{ items: ClientListItem[]; total: number; hasMore: boolean }> {
  const now = input.now ?? new Date();
  const own = await staffProfessionalId(db, actor);
  const page = Number.isInteger(input.page) && input.page > 0 ? input.page : 1;
  const pages = Number.isInteger(input.pages) && input.pages! > 0 ? input.pages! : 1;
  const query = input.query?.trim() ?? "";
  const lapsedBefore = new Date(now.getTime() - LAPSED_DAYS * DAY_MS);

  return withTenant(db, actor.tenantId, async (tx) => {
    const agg = bookingAggregates(tx, actor.tenantId, own, now);
    const where = and(
      eq(customers.tenantId, actor.tenantId),
      query ? customerMatch(query) : undefined,
      own ? isNotNull(agg.customerId) : undefined,
      input.filter === "upcoming" ? isNotNull(agg.nextBookingAt) : undefined,
      // A data vai como texto com `::timestamptz`: o driver do PostgreSQL em produção recusa um `Date` cru
      // comparado a uma coluna agregada (o PGlite dos testes aceita), e o filtro dava erro de servidor.
      input.filter === "lapsed" ? and(sql`${agg.lastVisitAt} < ${lapsedBefore.toISOString()}::timestamptz`, isNull(agg.nextBookingAt)) : undefined,
    );
    const join = eq(agg.customerId, customers.id);

    const rows = await tx
      .select({ id: customers.id, name: customers.name, phone: customers.phone, ...aggFields(agg) })
      .from(customers)
      .leftJoin(agg, join)
      .where(where)
      .orderBy(asc(customers.name), asc(customers.id))
      .limit(CLIENTS_PAGE_SIZE * pages)
      .offset((page - 1) * CLIENTS_PAGE_SIZE);
    const [count] = await tx
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(customers)
      .leftJoin(agg, join)
      .where(where);
    return {
      items: rows.map((r) => toListItem(r, own === null)),
      total: count.total,
      hasMore: (page - 1 + pages) * CLIENTS_PAGE_SIZE < count.total,
    };
  });
}

/**
 * Intervalo médio de retorno: média arredondada (Math.round) das diferenças em
 * dias de CALENDÁRIO no fuso do estabelecimento entre atendimentos concluídos
 * consecutivos (23h30 e 00h30 locais contam 1 dia, não 0).
 */
function averageReturnDays(starts: Date[], timezone: string): number | null {
  if (starts.length < 2) return null;
  const days = starts.map((d) => Date.parse(`${localDateOf(d, timezone)}T00:00:00Z`) / DAY_MS);
  let sum = 0;
  for (let i = 1; i < days.length; i++) sum += days[i] - days[i - 1];
  return Math.round(sum / (days.length - 1));
}

export async function getClientProfile(
  db: Db,
  actor: PanelActor,
  clientId: string,
  opts: { historyLimit?: number; now?: Date } = {},
): Promise<ClientProfile> {
  if (!UUID.test(clientId)) throw notFound();
  const now = opts.now ?? new Date();
  const limit = Math.max(1, Math.floor(opts.historyLimit ?? HISTORY_LIMIT));
  const own = await staffProfessionalId(db, actor);
  const scope = and(
    eq(bookings.tenantId, actor.tenantId),
    eq(bookings.customerId, clientId),
    own ? eq(bookings.professionalId, own) : undefined,
  );

  return withTenant(db, actor.tenantId, async (tx) => {
    const agg = bookingAggregates(tx, actor.tenantId, own, now, clientId);
    const [row] = await tx
      .select({
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        email: customers.email,
        notes: customers.notes,
        birthDay: customers.birthDay,
        birthMonth: customers.birthMonth,
        createdAt: customers.createdAt,
        timezone: tenants.timezone,
        hasAgg: isNotNull(agg.customerId),
        ...aggFields(agg),
      })
      .from(customers)
      .innerJoin(tenants, eq(tenants.id, customers.tenantId))
      .leftJoin(agg, eq(agg.customerId, customers.id))
      .where(and(eq(customers.tenantId, actor.tenantId), eq(customers.id, clientId)))
      .limit(1);
    // Fora do escopo do staff = sem agendamento dele com o cliente.
    if (!row || (own !== null && !row.hasAgg)) throw notFound();

    const completed = await tx
      .select({ startsAt: bookings.startsAt })
      .from(bookings)
      .where(and(scope, eq(bookings.status, "completed")))
      .orderBy(asc(bookings.startsAt));
    const historyRows = await tx
      .select({
        bookingId: bookings.id,
        startsAt: bookings.startsAt,
        status: bookings.status,
        totalCents: sql<number>`coalesce(${bookings.chargedCents}, ${bookings.totalCents})`.mapWith(Number),
        professionalName: professionals.name,
      })
      .from(bookings)
      .innerJoin(
        professionals,
        and(eq(professionals.tenantId, bookings.tenantId), eq(professionals.id, bookings.professionalId)),
      )
      .where(scope)
      .orderBy(desc(bookings.startsAt), desc(bookings.id))
      .limit(limit);
    const [count] = await tx
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(bookings)
      .where(scope);

    const lines = historyRows.length
      ? await tx
          .select({ bookingId: bookingServices.bookingId, name: bookingServices.name })
          .from(bookingServices)
          .where(
            and(
              eq(bookingServices.tenantId, actor.tenantId),
              inArray(
                bookingServices.bookingId,
                historyRows.map((h) => h.bookingId),
              ),
            ),
          )
          .orderBy(asc(bookingServices.position))
      : [];

    return {
      ...toListItem(row, own === null),
      email: row.email,
      notes: row.notes,
      birthDay: row.birthDay,
      birthMonth: row.birthMonth,
      createdAt: row.createdAt,
      returnEveryDays: averageReturnDays(
        completed.map((c) => c.startsAt),
        row.timezone,
      ),
      history: historyRows.map((h) => ({
        ...h,
        services: lines.filter((l) => l.bookingId === h.bookingId).map((l) => l.name),
      })),
      historyTotal: count.total,
    };
  });
}

const forbidden = () => new ClientError("forbidden");

export type BirthdayItem = {
  id: string;
  name: string;
  phone: string;
  birthDay: number;
  birthMonth: number;
  /** Dias até o aniversário (0 = hoje). Na janela "mês", negativo = já passou neste mês. */
  daysUntil: number;
};

/**
 * Clientes que fazem aniversário na janela pedida, do mais próximo ao mais distante. Só proprietário e
 * recepção: o profissional enxerga apenas os clientes que atendeu e não recebe esta lista.
 */
export async function listBirthdays(
  db: Db,
  actor: PanelActor,
  input: { window: BirthdayWindow; now?: Date },
): Promise<{ items: BirthdayItem[]; business: string }> {
  if (actor.role === "staff") throw forbidden();
  const now = input.now ?? new Date();
  return withTenant(db, actor.tenantId, async (tx) => {
    const [tenant] = await tx
      .select({ name: tenants.name, timezone: tenants.timezone })
      .from(tenants)
      .where(eq(tenants.id, actor.tenantId))
      .limit(1);
    if (!tenant) throw notFound();
    const today = localDateOf(now, tenant.timezone);
    const rows = await tx
      .select({
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        birthDay: customers.birthDay,
        birthMonth: customers.birthMonth,
      })
      .from(customers)
      .where(and(eq(customers.tenantId, actor.tenantId), isNotNull(customers.birthDay), isNotNull(customers.birthMonth)));
    const items: BirthdayItem[] = [];
    for (const r of rows) {
      const daysUntil = birthdayOffset(r.birthDay!, r.birthMonth!, today, input.window);
      if (daysUntil !== null) items.push({ id: r.id, name: r.name, phone: r.phone, birthDay: r.birthDay!, birthMonth: r.birthMonth!, daysUntil });
    }
    items.sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name, "pt-BR"));
    return { items, business: tenant.name };
  });
}

export type TopClientPeriod = "90d" | "12m" | "all";
export type TopClientSort = "total" | "visits";

export type TopClientItem = {
  id: string;
  name: string;
  phone: string;
  visits: number;
  totalCents: number;
  averageTicketCents: number;
  lastVisitAt: Date;
};

export const TOP_CLIENTS_LIMIT = 50;

/**
 * Ranking dos melhores clientes no período: só atendimentos concluídos (faltas e cancelamentos não contam).
 * Vale o valor do agendamento. Proprietário e recepção, os mesmos que já veem o total gasto na lista.
 */
export async function listTopClients(
  db: Db,
  actor: PanelActor,
  input: { period: TopClientPeriod; sort: TopClientSort; now?: Date },
): Promise<TopClientItem[]> {
  if (actor.role === "staff") throw forbidden();
  const now = input.now ?? new Date();
  const days = input.period === "90d" ? 90 : input.period === "12m" ? 365 : null;
  const since = days === null ? null : new Date(now.getTime() - days * DAY_MS);

  return withTenant(db, actor.tenantId, async (tx) => {
    const visits = sql<number>`count(*)`.mapWith(Number);
    const total = sql<number>`coalesce(sum(coalesce(${bookings.chargedCents}, ${bookings.totalCents})), 0)`.mapWith(Number);
    const rows = await tx
      .select({
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        visits,
        totalCents: total,
        lastVisitAt: sql<Date>`max(${bookings.startsAt})`.mapWith(bookings.startsAt),
      })
      .from(bookings)
      .innerJoin(customers, and(eq(customers.tenantId, bookings.tenantId), eq(customers.id, bookings.customerId)))
      .where(
        and(
          eq(bookings.tenantId, actor.tenantId),
          eq(bookings.status, "completed"),
          since ? sql`${bookings.startsAt} >= ${since.toISOString()}::timestamptz` : undefined,
        ),
      )
      .groupBy(customers.id, customers.name, customers.phone)
      .orderBy(
        ...(input.sort === "visits" ? [desc(visits), desc(total)] : [desc(total), desc(visits)]),
        asc(customers.name),
        asc(customers.id),
      )
      .limit(TOP_CLIENTS_LIMIT);
    return rows.map((r) => ({
      ...r,
      averageTicketCents: r.visits > 0 ? Math.round(r.totalCents / r.visits) : 0,
    }));
  });
}
