import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { auditLog, billingDiscounts, billingInvoices, billingSubscriptions, plans, tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import { updateRemoteAmountFor, type Config } from "./change-plan";
import { effectivePrice } from "./effective-price";
import { paidThrough } from "./paid-through";

const OPEN_INVOICE = ["pending", "in_process", "rejected"];
const DAY = 86_400_000;

type Subscription = typeof billingSubscriptions.$inferSelect;
export type SyncOutcome = "synced" | "unchanged" | "skipped" | "failed";

/**
 * Uma fatura em aberto (pendente, em análise ou recusada aguardando nova tentativa) fica com o valor
 * antigo. Mudar o valor da assinatura agora faria a conciliação dela falhar, então a sincronização espera.
 * Fatura recusada de um período que já foi superado por um pagamento posterior não conta.
 */
function hasOpenInvoice(invoices: Array<{ providerStatus: string; dueAt: Date | null }>): boolean {
  const lastPaid = Math.max(0, ...invoices.filter((i) => i.providerStatus === "approved").map((i) => i.dueAt?.getTime() ?? 0));
  return invoices.some((i) => OPEN_INVOICE.includes(i.providerStatus) && (i.dueAt?.getTime() ?? Infinity) >= lastPaid);
}

/**
 * Põe o valor da assinatura no cartão (no provedor e aqui) igual ao preço efetivo da PRÓXIMA cobrança:
 * começa, termina ou some um desconto. Provedor primeiro, banco depois; repetir é seguro (mesmo valor).
 * Nunca mexe com fatura em aberto, e uma falha no provedor deixa o banco como estava.
 */
export async function syncSubscriptionPrice(db: Db, subscription: Subscription, config: Config | null, now = new Date()): Promise<SyncOutcome> {
  if (subscription.providerStatus !== "authorized" || !subscription.providerId || subscription.priceCents === null) return "skipped";
  const invoices = await db.select({ providerStatus: billingInvoices.providerStatus, dueAt: billingInvoices.dueAt, paidAt: billingInvoices.paidAt })
    .from(billingInvoices).where(eq(billingInvoices.subscriptionId, subscription.id));
  const next = paidThrough(invoices);
  if (!next) return "skipped";
  const [plan] = await db.select({ id: plans.id, priceCents: plans.priceCents }).from(plans).where(eq(plans.id, subscription.planId)).limit(1);
  if (!plan) return "skipped";
  const expected = await effectivePrice(db, subscription.tenantId, plan, next);
  if (expected.priceCents === subscription.priceCents) return "unchanged";
  if (hasOpenInvoice(invoices)) return "skipped";

  try {
    await updateRemoteAmountFor({ id: subscription.id, provider: subscription.provider, providerId: subscription.providerId }, expected.priceCents, config);
  } catch (error) {
    console.warn(`Preço combinado não sincronizado (${subscription.id}): ${error instanceof Error ? error.message : "erro"}`);
    if (next.getTime() - now.getTime() < DAY) await recordLateSync(db, subscription, next, now);
    return "failed";
  }
  let reason = "discount_started";
  if (!expected.discountId) {
    const [previous] = subscription.discountId ? await db.select({ status: billingDiscounts.status }).from(billingDiscounts).where(eq(billingDiscounts.id, subscription.discountId)).limit(1) : [];
    reason = previous?.status === "revoked" ? "discount_revoked" : "discount_ended";
  }
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ priceCents: billingSubscriptions.priceCents }).from(billingSubscriptions).where(eq(billingSubscriptions.id, subscription.id)).limit(1).for("update");
    if (!row || row.priceCents !== subscription.priceCents) return;
    await tx.update(billingSubscriptions).set({ priceCents: expected.priceCents, discountId: expected.discountId }).where(eq(billingSubscriptions.id, subscription.id));
    await tx.insert(auditLog).values({ tenantId: subscription.tenantId, action: "billing.price_synced", details: { subscriptionId: subscription.id, from: subscription.priceCents, to: expected.priceCents, reason } });
  });
  return "synced";
}

/** Falta menos de um dia para a cobrança e o valor no provedor ainda não bateu: avisa o admin (uma vez por dia). */
async function recordLateSync(db: Db, subscription: Subscription, next: Date, now: Date) {
  const [recent] = await db.select({ id: auditLog.id }).from(auditLog).where(and(
    eq(auditLog.tenantId, subscription.tenantId), eq(auditLog.action, "billing.price_sync_late"),
    gte(auditLog.createdAt, new Date(now.getTime() - DAY)), sql`${auditLog.details}->>'subscriptionId' = ${subscription.id}`,
  )).limit(1);
  if (recent) return;
  await db.insert(auditLog).values({ tenantId: subscription.tenantId, action: "billing.price_sync_late", details: { subscriptionId: subscription.id, nextChargeAt: next.toISOString() }, createdAt: now });
}

/** Cartão do estabelecimento, logo depois de conceder ou encerrar um desconto (melhor esforço; o ciclo resolve o resto). */
export async function syncTenantPrice(db: Db, tenantId: string, config: Config | null, now = new Date()): Promise<SyncOutcome> {
  const [subscription] = await db.select().from(billingSubscriptions)
    .where(and(eq(billingSubscriptions.tenantId, tenantId), eq(billingSubscriptions.providerStatus, "authorized"))).limit(1);
  if (!subscription) return "skipped";
  return syncSubscriptionPrice(db, subscription, config, now);
}

/** Um ciclo: ajusta o valor de todas as assinaturas ativas no cartão que mudaram de preço efetivo. */
export async function syncDiscountedPrices(db: Db, config: Config | null, now = new Date()): Promise<{ synced: number; failed: number }> {
  const result = { synced: 0, failed: 0 };
  const subscriptions = await db.select().from(billingSubscriptions)
    .where(and(eq(billingSubscriptions.providerStatus, "authorized"), inArray(billingSubscriptions.tenantId, db.select({ id: tenants.id }).from(tenants).where(eq(tenants.status, "active")))))
    .limit(500);
  for (const subscription of subscriptions) {
    const outcome = await syncSubscriptionPrice(db, subscription, config, now);
    if (outcome === "synced") result.synced++;
    if (outcome === "failed") result.failed++;
  }
  return result;
}
