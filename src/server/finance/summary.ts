import { and, eq, sql } from "drizzle-orm";
import { bookings, EXPENSE_CATEGORIES, expenses, tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import { withTenant } from "@/server/tenant-db";
import { FinanceError, type FinanceActor } from "./closings";
import { monthRange, type ExpenseCategory } from "./expenses";

export type MonthTotals = {
  month: string;
  /** Atendidos no mês, pelo valor cobrado (ou o total da reserva quando não foi informado). */
  revenueCents: number;
  completedCount: number;
  /** Receita por forma de pagamento; `null` = não informado. */
  byMethod: Array<{ method: string | null; cents: number; count: number }>;
  /** Comissões calculadas dos atendidos do mês. */
  commissionCents: number;
  /** Atendidos do mês sem comissão calculada (o resultado não os considera). */
  uncalculatedCount: number;
  expensesCents: number;
  byCategory: Array<{ category: ExpenseCategory; cents: number }>;
  /** Receita − comissões − despesas, só do que foi lançado. */
  resultCents: number;
};

export type FinanceSummary = { current: MonthTotals; previous: MonthTotals };

export const previousMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

async function totalsFor(db: Db, tenantId: string, month: string): Promise<MonthTotals> {
  const { from, to } = monthRange(month);
  return withTenant(db, tenantId, async (tx) => {
    const [tz] = await tx.select({ timezone: tenants.timezone }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const day = sql`(${bookings.startsAt} at time zone ${tz?.timezone ?? "America/Sao_Paulo"}::text)::date`;
    const value = sql<number>`coalesce(${bookings.chargedCents}, ${bookings.totalCents})`;
    const methods = await tx
      .select({
        method: bookings.paymentMethod,
        cents: sql<number>`coalesce(sum(${value}), 0)`.mapWith(Number),
        count: sql<number>`count(*)`.mapWith(Number),
        commission: sql<number>`coalesce(sum(${bookings.commissionCents}), 0)`.mapWith(Number),
        uncalculated: sql<number>`count(*) filter (where ${bookings.commissionCents} is null)`.mapWith(Number),
      })
      .from(bookings)
      .where(and(eq(bookings.tenantId, tenantId), eq(bookings.status, "completed"), sql`${day} >= ${from}::date`, sql`${day} <= ${to}::date`))
      .groupBy(bookings.paymentMethod);
    const cats = await tx
      .select({ category: expenses.category, cents: sql<number>`coalesce(sum(${expenses.amountCents}), 0)`.mapWith(Number) })
      .from(expenses)
      .where(and(eq(expenses.tenantId, tenantId), sql`${expenses.expenseDate} >= ${from}::date`, sql`${expenses.expenseDate} <= ${to}::date`))
      .groupBy(expenses.category);

    const revenue = methods.reduce((n, m) => n + m.cents, 0);
    const commission = methods.reduce((n, m) => n + m.commission, 0);
    const expensesCents = cats.reduce((n, c) => n + c.cents, 0);
    return {
      month,
      revenueCents: revenue,
      completedCount: methods.reduce((n, m) => n + m.count, 0),
      byMethod: methods.map((m) => ({ method: m.method, cents: m.cents, count: m.count })).sort((a, b) => b.cents - a.cents),
      commissionCents: commission,
      uncalculatedCount: methods.reduce((n, m) => n + m.uncalculated, 0),
      expensesCents,
      byCategory: EXPENSE_CATEGORIES.map((c) => ({ category: c, cents: cats.find((x) => x.category === c)?.cents ?? 0 })).filter((c) => c.cents > 0).sort((a, b) => b.cents - a.cents),
      resultCents: revenue - commission - expensesCents,
    };
  });
}

/** Resumo do mês e do mês anterior (para comparar). Só proprietário. */
export async function getFinanceSummary(db: Db, actor: FinanceActor, month: string): Promise<FinanceSummary> {
  if (actor.role !== "owner") throw new FinanceError("Só o proprietário acessa o resumo financeiro.");
  const [current, previous] = await Promise.all([totalsFor(db, actor.tenantId, month), totalsFor(db, actor.tenantId, previousMonth(month))]);
  return { current, previous };
}
