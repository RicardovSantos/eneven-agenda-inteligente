import { and, count, eq, gt, gte, isNotNull, lte, ne, or, sql } from "drizzle-orm";
import { billingDiscounts, bookings, plans, tenants } from "@/db/schema";
import { PRICE_FLOOR_CENTS } from "@/server/billing/effective-price";
import type { Db } from "@/db/types";

const DAY_MS = 86_400_000;

export type PlatformMetrics = {
  /** Soma dos preços efetivos (centavos, com o preço combinado de hoje) dos estabelecimentos `active`. */
  mrrCents: number;
  activeCount: number;
  /** Testes em andamento (`trial` com prazo no futuro). */
  trialCount: number;
  trialEndingIn7Days: number;
  /** Convertidos = já ativaram; finalizados = ativaram ou o teste terminou. */
  conversion: { converted: number; finished: number; rate: number | null };
  /** Agendamentos não cancelados com início nos últimos 30 dias. */
  bookings30d: number;
  /** Parte desses agendamentos que veio da página pública (0 a 1). */
  publicShare: number | null;
};

/**
 * Números da plataforma. Consultas agregadas entre estabelecimentos, feitas na
 * conexão do dono do banco: só chame depois de `requireSuperAdminSession()`.
 */
export async function getPlatformMetrics(
  db: Db,
  now: Date = new Date(),
): Promise<PlatformMetrics> {
  const in7Days = new Date(now.getTime() + 7 * DAY_MS);
  const since = new Date(now.getTime() - 30 * DAY_MS);

  // Mesma regra de `applyDiscount`: o fixo só vale no plano combinado, o percentual vale em qualquer um, nunca acima do
  // preço do plano nem abaixo do piso. Um desconto já vencido (`ends_at` no passado) não conta.
  const effectivePrice = sql<number>`case
    when ${billingDiscounts.id} is null then ${plans.priceCents}
    when ${billingDiscounts.kind} = 'fixed_price' and ${billingDiscounts.planId} = ${plans.id} then least(${plans.priceCents}, greatest(${PRICE_FLOOR_CENTS}, ${billingDiscounts.value}))
    when ${billingDiscounts.kind} = 'percent' then least(${plans.priceCents}, greatest(${PRICE_FLOOR_CENTS}, floor((${plans.priceCents} * (100 - ${billingDiscounts.value}) + 50) / 100)))
    else ${plans.priceCents} end`;
  const [mrr] = await db
    .select({
      total: sql<number>`coalesce(sum(${effectivePrice}), 0)::int`,
      activeCount: count(),
    })
    .from(tenants)
    .innerJoin(plans, eq(plans.id, tenants.planId))
    .leftJoin(billingDiscounts, and(
      eq(billingDiscounts.tenantId, tenants.id),
      eq(billingDiscounts.status, "active"),
      or(sql`${billingDiscounts.endsAt} is null`, gt(billingDiscounts.endsAt, now)),
    ))
    .where(eq(tenants.status, "active"));

  const [trials] = await db
    .select({
      running: sql<number>`count(*) filter (where ${gt(tenants.trialEndsAt, now)})::int`,
      ending: sql<number>`count(*) filter (where ${gt(tenants.trialEndsAt, now)} and ${lte(tenants.trialEndsAt, in7Days)})::int`,
    })
    .from(tenants)
    .where(eq(tenants.status, "trial"));

  const [conv] = await db
    .select({
      converted: sql<number>`count(*) filter (where ${isNotNull(tenants.activatedAt)})::int`,
      finished: sql<number>`count(*) filter (where ${or(isNotNull(tenants.activatedAt), lte(tenants.trialEndsAt, now))})::int`,
    })
    .from(tenants);

  const [usage] = await db
    .select({
      total: count(),
      publicCount: sql<number>`count(*) filter (where ${eq(bookings.source, "public")})::int`,
    })
    .from(bookings)
    .where(and(gte(bookings.startsAt, since), lte(bookings.startsAt, now), ne(bookings.status, "canceled")));

  return {
    mrrCents: mrr.total,
    activeCount: mrr.activeCount,
    trialCount: trials.running,
    trialEndingIn7Days: trials.ending,
    conversion: {
      converted: conv.converted,
      finished: conv.finished,
      rate: conv.finished > 0 ? conv.converted / conv.finished : null,
    },
    bookings30d: usage.total,
    publicShare: usage.total > 0 ? usage.publicCount / usage.total : null,
  };
}
