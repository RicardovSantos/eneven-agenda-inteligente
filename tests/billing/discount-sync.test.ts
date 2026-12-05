import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { auditLog, billingDiscounts, billingInvoices, billingSubscriptions, plans, tenants } from "@/db/schema";
import { syncDiscountedPrices, syncTenantPrice } from "@/server/billing/discount-sync";
import { grantDiscount } from "@/server/billing/discounts";
import { addMonthsUtc } from "@/server/billing/paid-through";
import { reconcileStripeInvoice } from "@/server/billing/stripe/reconcile";
import { seedTenant } from "../helpers/agenda-fixtures";
import { createTestDb } from "../helpers/test-db";
import { users } from "@/db/schema";

const TOKEN = "APP_USR-1-2-3-4";
const stubLive = () => { for (const [k, v] of Object.entries({ NODE_ENV: "production", MERCADO_PAGO_LIVE_MODE: "true", MERCADO_PAGO_ACCESS_TOKEN: TOKEN, MERCADO_PAGO_COLLECTOR_ID: "4" })) vi.stubEnv(k, v); };
afterEach(() => vi.unstubAllEnvs());

type Db = Awaited<ReturnType<typeof createTestDb>>;
const NOW = new Date("2030-01-05T12:00:00Z");
const cfg = (fetcher: typeof fetch) => ({ accessToken: TOKEN, collectorId: "4", live: true, fetcher });
const remote = (reference: string, priceCents: number) => ({ id: "sub-1", external_reference: reference, collector_id: 4, status: "authorized", auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: priceCents / 100, currency_id: "BRL" } });

/** Assinatura ativa no cartão, com a última fatura paga em 10/01/2030 (próxima cobrança em 10/02). */
async function setup(db: Db, { priceCents, invoiceStatus = "approved" }: { priceCents?: number; invoiceStatus?: string } = {}) {
  const [, plan] = await db.select().from(plans).orderBy(plans.sortOrder);
  const tenant = await seedTenant(db);
  await db.update(tenants).set({ status: "active", planId: plan.id }).where(eq(tenants.id, tenant.id));
  const [admin] = await db.insert(users).values({ name: "Admin", email: `a${Math.random()}@example.com`, emailVerifiedAt: new Date() }).returning();
  const [subscription] = await db.insert(billingSubscriptions).values({ tenantId: tenant.id, planId: plan.id, priceCents: priceCents ?? plan.priceCents, providerId: "sub-1", providerStatus: "authorized" }).returning();
  await db.insert(billingInvoices).values({ tenantId: tenant.id, subscriptionId: subscription.id, providerId: "inv-1", paymentId: invoiceStatus === "approved" ? "pay-1" : null, providerStatus: invoiceStatus, amountCents: subscription.priceCents!, dueAt: new Date("2030-01-10T00:00:00Z"), paidAt: invoiceStatus === "approved" ? new Date("2030-01-10T00:00:00Z") : null });
  return { db, tenant, plan, admin, subscription };
}
const grant = (s: Awaited<ReturnType<typeof setup>>, extra: Partial<Parameters<typeof grantDiscount>[1]> = {}) =>
  grantDiscount(s.db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "x", ...extra }, NOW);
const subscriptionRow = async (db: Db) => (await db.select().from(billingSubscriptions))[0];

describe("sincronização do valor no cartão", () => {
  it("desconto concedido no meio do ciclo: muda o valor no provedor e depois aqui, com auditoria", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db);
    const discount = await grant(s);
    const fetcher = vi.fn(async () => Response.json(remote(s.subscription.id, 5500)));
    expect(await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), NOW)).toBe("synced");
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.mercadopago.com/preapproval/sub-1");
    expect(JSON.parse(String(init.body))).toEqual({ auto_recurring: { transaction_amount: 55, currency_id: "BRL" } });
    expect(await subscriptionRow(db)).toMatchObject({ priceCents: 5500, discountId: discount.id });
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "billing.price_synced"));
    expect(audit.details).toMatchObject({ from: s.plan.priceCents, to: 5500, reason: "discount_started" });
  });

  it("segunda rodada não chama o provedor de novo", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db);
    await grant(s);
    const fetcher = vi.fn(async () => Response.json(remote(s.subscription.id, 5500)));
    await syncDiscountedPrices(db, cfg(fetcher as unknown as typeof fetch), NOW);
    expect(await syncDiscountedPrices(db, cfg(fetcher as unknown as typeof fetch), NOW)).toEqual({ synced: 0, failed: 0 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("fim do desconto: volta ao preço do plano no provedor antes da próxima cobrança", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db, { priceCents: 5500 });
    // Último mês com desconto já pago (10/01): a próxima cobrança, em 10/02, passa do fim (10/02 00:00).
    const [discount] = await db.insert(billingDiscounts).values({ tenantId: s.tenant.id, source: "admin", kind: "fixed_price", value: 5500, planId: s.plan.id, months: 12, firstChargeAt: new Date("2029-02-10T00:00:00Z"), endsAt: new Date("2030-02-10T00:00:00Z"), reason: "x" }).returning();
    await db.update(billingSubscriptions).set({ discountId: discount.id }).where(eq(billingSubscriptions.id, s.subscription.id));
    const fetcher = vi.fn(async () => Response.json(remote(s.subscription.id, s.plan.priceCents)));
    expect(await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), NOW)).toBe("synced");
    expect(JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ auto_recurring: { transaction_amount: s.plan.priceCents / 100, currency_id: "BRL" } });
    expect(await subscriptionRow(db)).toMatchObject({ priceCents: s.plan.priceCents, discountId: null });
    expect((await db.select().from(auditLog).where(eq(auditLog.action, "billing.price_synced")))[0].details).toMatchObject({ reason: "discount_ended" });
  });

  it("desconto revogado: volta ao preço do plano e registra o motivo", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db, { priceCents: 5500 });
    const [discount] = await db.insert(billingDiscounts).values({ tenantId: s.tenant.id, source: "admin", kind: "fixed_price", value: 5500, planId: s.plan.id, months: 12, status: "revoked", endedReason: "revoked", endedAt: NOW, reason: "x" }).returning();
    await db.update(billingSubscriptions).set({ discountId: discount.id }).where(eq(billingSubscriptions.id, s.subscription.id));
    const fetcher = vi.fn(async () => Response.json(remote(s.subscription.id, s.plan.priceCents)));
    await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), NOW);
    expect((await db.select().from(auditLog).where(eq(auditLog.action, "billing.price_synced")))[0].details).toMatchObject({ reason: "discount_revoked" });
  });

  it.each(["pending", "in_process", "rejected"])("fatura %s em aberto: não chama o provedor", async (status) => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db);
    await grant(s);
    await db.insert(billingInvoices).values({ tenantId: s.tenant.id, subscriptionId: s.subscription.id, providerId: "inv-2", providerStatus: status, amountCents: s.plan.priceCents, dueAt: new Date("2030-02-10T00:00:00Z") });
    const fetcher = vi.fn();
    expect(await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), NOW)).toBe("skipped");
    expect(fetcher).not.toHaveBeenCalled();
    expect((await subscriptionRow(db)).priceCents).toBe(s.plan.priceCents);
  });

  it("fatura recusada de um período que já foi pago depois não bloqueia", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db);
    await grant(s);
    await db.insert(billingInvoices).values({ tenantId: s.tenant.id, subscriptionId: s.subscription.id, providerId: "inv-old", providerStatus: "rejected", amountCents: s.plan.priceCents, dueAt: new Date("2029-12-10T00:00:00Z") });
    const fetcher = vi.fn(async () => Response.json(remote(s.subscription.id, 5500)));
    expect(await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), NOW)).toBe("synced");
  });

  it("falha no provedor: o banco continua como estava", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db);
    await grant(s);
    const fetcher = vi.fn(async () => new Response("erro", { status: 500 }));
    expect(await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), NOW)).toBe("failed");
    expect((await subscriptionRow(db)).priceCents).toBe(s.plan.priceCents);
    expect(await db.select().from(auditLog).where(eq(auditLog.action, "billing.price_synced"))).toHaveLength(0);
  });

  it("falha com menos de 1 dia para a cobrança: avisa o admin uma vez só", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db);
    await grant(s);
    const fetcher = vi.fn(async () => new Response("erro", { status: 500 }));
    const late = new Date("2030-02-09T18:00:00Z");
    await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), late);
    await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), new Date(late.getTime() + 3_600_000));
    expect(await db.select().from(auditLog).where(eq(auditLog.action, "billing.price_sync_late"))).toHaveLength(1);
  });

  it("assinatura sem nenhuma fatura paga não é mexida", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db, { invoiceStatus: "pending" });
    await grant(s);
    const fetcher = vi.fn();
    expect(await syncTenantPrice(db, s.tenant.id, cfg(fetcher as unknown as typeof fetch), NOW)).toBe("skipped");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sem desconto nenhum nada acontece", async () => {
    stubLive();
    const db = await createTestDb();
    const s = await setup(db);
    const fetcher = vi.fn();
    expect(await syncDiscountedPrices(db, cfg(fetcher as unknown as typeof fetch), NOW)).toEqual({ synced: 0, failed: 0 });
    expect(fetcher).not.toHaveBeenCalled();
    expect((await subscriptionRow(db)).priceCents).toBe(s.plan.priceCents);
  });
});

describe("fatura do cartão com valor combinado", () => {
  /** Fatura da Stripe (`in_`) paga, para a assinatura `sub_1`. */
  function stripeFor(priceCents: number) {
    const invoice = {
      id: "in_1", status: "paid", currency: "brl", total: priceCents, attempt_count: 1, created: 1_894_000_000, due_date: 1_894_000_000,
      status_transitions: { paid_at: 1_894_000_100, finalized_at: 1_894_000_000 },
      parent: { subscription_details: { subscription: "sub_1" } }, payments: { data: [{ payment: { payment_intent: "pi_1" } }] },
    };
    const subscription = {
      id: "sub_1", status: "active", cancel_at_period_end: false, customer: "cus_1", metadata: {} as Record<string, string>,
      items: { data: [{ id: "si_1", current_period_end: 1_896_000_000, price: { currency: "brl", unit_amount: priceCents, recurring: { interval: "month", interval_count: 1 }, product: "prod_1" } }] },
    };
    return { invoice, subscription };
  }

  it("Stripe: a 1ª fatura paga com o valor combinado fixa o início do desconto", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const discount = await grant(s);
    await db.update(billingSubscriptions).set({ provider: "stripe", providerId: "sub_1", priceCents: 5500, discountId: discount.id }).where(eq(billingSubscriptions.id, s.subscription.id));
    const { invoice, subscription } = stripeFor(5500);
    subscription.metadata = { agenda_subscription_id: s.subscription.id, agenda_tenant_id: s.tenant.id };
    const stripe = { invoices: { retrieve: async () => invoice }, subscriptions: { retrieve: async () => subscription } };
    await reconcileStripeInvoice(db, stripe as never, "in_1", NOW);
    const [saved] = await db.select().from(billingDiscounts);
    expect(saved.firstChargeAt).toEqual(new Date(1_894_000_000 * 1000));
    expect(saved.endsAt).toEqual(addMonthsUtc(new Date(1_894_000_000 * 1000), 12));
  });

  it("Stripe: fatura de 69,90 numa assinatura gravada em 55,00 é recusada", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const discount = await grant(s);
    await db.update(billingSubscriptions).set({ provider: "stripe", providerId: "sub_1", priceCents: 5500, discountId: discount.id }).where(eq(billingSubscriptions.id, s.subscription.id));
    const { invoice, subscription } = stripeFor(5500);
    invoice.total = s.plan.priceCents;
    subscription.metadata = { agenda_subscription_id: s.subscription.id, agenda_tenant_id: s.tenant.id };
    const stripe = { invoices: { retrieve: async () => invoice }, subscriptions: { retrieve: async () => subscription } };
    await expect(reconcileStripeInvoice(db, stripe as never, "in_1", NOW)).rejects.toThrow("Valor de fatura inválido");
  });
});
