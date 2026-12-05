import { and, desc, eq } from "drizzle-orm";
import { billingDiscounts, billingInvoices, billingSubscriptions, plans, tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import { effectivePrice } from "@/server/billing/effective-price";
import { paidThrough } from "@/server/billing/paid-through";

export type TenantDiscountView = {
  planName: string;
  planPriceCents: number;
  active: null | {
    id: string; source: string; kind: "fixed_price" | "percent"; value: number; months: number | null;
    firstChargeAt: Date | null; endsAt: Date | null; reason: string; createdAt: Date; couponId: string | null;
  };
  /** Valor da próxima cobrança com o desconto de hoje. */
  effectivePriceCents: number;
  /** Cartão: o valor guardado bate com o esperado? `null` quando não há assinatura ativa no cartão. */
  card: null | { providerPriceCents: number; expectedPriceCents: number; synced: boolean };
  history: Array<{ id: string; kind: string; value: number; status: string; endedReason: string | null; createdAt: Date; endedAt: Date | null }>;
};

/** O que a ficha do estabelecimento mostra do preço combinado. Só chame depois de `requireSuperAdminSession()`. */
export async function getTenantDiscountView(db: Db, tenantId: string, now = new Date()): Promise<TenantDiscountView | null> {
  const [row] = await db.select({ planId: plans.id, planName: plans.name, planPriceCents: plans.priceCents })
    .from(tenants).innerJoin(plans, eq(plans.id, tenants.planId)).where(eq(tenants.id, tenantId)).limit(1);
  if (!row) return null;
  const rows = await db.select().from(billingDiscounts).where(eq(billingDiscounts.tenantId, tenantId)).orderBy(desc(billingDiscounts.createdAt)).limit(10);
  const active = rows.find((item) => item.status === "active") ?? null;
  const plan = { id: row.planId, priceCents: row.planPriceCents };
  const price = await effectivePrice(db, tenantId, plan, now);

  let card: TenantDiscountView["card"] = null;
  const [subscription] = await db.select().from(billingSubscriptions)
    .where(and(eq(billingSubscriptions.tenantId, tenantId), eq(billingSubscriptions.providerStatus, "authorized"))).limit(1);
  if (subscription && subscription.priceCents !== null) {
    const invoices = await db.select({ providerStatus: billingInvoices.providerStatus, dueAt: billingInvoices.dueAt, paidAt: billingInvoices.paidAt }).from(billingInvoices).where(eq(billingInvoices.subscriptionId, subscription.id));
    const [subscriptionPlan] = await db.select({ id: plans.id, priceCents: plans.priceCents }).from(plans).where(eq(plans.id, subscription.planId)).limit(1);
    const expected = subscriptionPlan ? (await effectivePrice(db, tenantId, subscriptionPlan, paidThrough(invoices) ?? now)).priceCents : subscription.priceCents;
    card = { providerPriceCents: subscription.priceCents, expectedPriceCents: expected, synced: expected === subscription.priceCents };
  }
  return {
    planName: row.planName, planPriceCents: row.planPriceCents, effectivePriceCents: price.priceCents, card,
    active: active ? { id: active.id, source: active.source, kind: active.kind as "fixed_price" | "percent", value: active.value, months: active.months, firstChargeAt: active.firstChargeAt, endsAt: active.endsAt, reason: active.reason, createdAt: active.createdAt, couponId: active.couponId } : null,
    history: rows.filter((item) => item.status !== "active").map((item) => ({ id: item.id, kind: item.kind, value: item.value, status: item.status, endedReason: item.endedReason, createdAt: item.createdAt, endedAt: item.endedAt })),
  };
}
