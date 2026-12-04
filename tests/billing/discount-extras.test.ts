import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { billingDiscounts, billingInvoices, billingSubscriptions, memberships, plans, users } from "@/db/schema";
import { grantDiscount, processDiscountEndingNotices } from "@/server/billing/discounts";
import { reconcilePayment } from "@/server/billing/reconcile-payment";
import { exportTenantAgenda } from "@/server/export/agenda";
import { getPlatformMetrics } from "@/server/platform/metrics";
import { seedTenant } from "../helpers/agenda-fixtures";
import { DAY, NOW, seedPlatformTenant } from "../helpers/platform-fixtures";
import { createTestDb } from "../helpers/test-db";

const DAY_MS = 86_400_000;

async function admin(db: Awaited<ReturnType<typeof createTestDb>>) {
  const [row] = await db.insert(users).values({ name: "Admin", email: `a${Math.random()}@example.com` }).returning();
  return row;
}

describe("aviso de fim do preço combinado", () => {
  async function setup() {
    const db = await createTestDb();
    const tenant = await seedTenant(db);
    const a = await admin(db);
    const d = await grantDiscount(db, { tenantId: tenant.id, actorUserId: a.id, kind: "percent", value: 20, endsAt: new Date(NOW.getTime() + 10 * DAY_MS), reason: "x" }, NOW);
    return { db, tenant, d };
  }

  it("avisa uma vez, só quando faltam 15 dias ou menos", async () => {
    const { db, d } = await setup();
    const sent: string[] = [];
    const send = async (tenantId: string) => { sent.push(tenantId); };
    expect(await processDiscountEndingNotices(db, send, NOW)).toEqual({ sent: 1, uncertain: 0 });
    expect(await processDiscountEndingNotices(db, send, NOW)).toEqual({ sent: 0, uncertain: 0 });
    expect(sent).toHaveLength(1);
    const [row] = await db.select().from(billingDiscounts).where(eq(billingDiscounts.id, d.id));
    expect(row.endingNoticeAt).not.toBeNull();
  });

  it("não avisa cedo demais nem de desconto encerrado", async () => {
    const { db, d } = await setup();
    const early = new Date(NOW.getTime() - 10 * DAY_MS);
    expect(await processDiscountEndingNotices(db, async () => {}, early)).toEqual({ sent: 0, uncertain: 0 });
    await db.update(billingDiscounts).set({ status: "ended" }).where(eq(billingDiscounts.id, d.id));
    expect(await processDiscountEndingNotices(db, async () => {}, NOW)).toEqual({ sent: 0, uncertain: 0 });
  });

  it("falha no envio fica como incerta e não repete sozinha", async () => {
    const { db } = await setup();
    const fail = async () => { throw new Error("smtp"); };
    expect(await processDiscountEndingNotices(db, fail, NOW)).toEqual({ sent: 0, uncertain: 1 });
    expect(await processDiscountEndingNotices(db, fail, NOW)).toEqual({ sent: 0, uncertain: 0 });
  });
});

describe("preço combinado nas métricas, exportação e cartão", () => {
  it("MRR soma o preço efetivo (preço fixo e percentual), não o de tabela", async () => {
    const db = await createTestDb();
    const past = new Date(NOW.getTime() - DAY);
    const a = await seedPlatformTenant(db, { status: "active", plan: "essencial", activatedAt: past });
    const b = await seedPlatformTenant(db, { status: "active", plan: "studio", activatedAt: past });
    const before = (await getPlatformMetrics(db, NOW)).mrrCents;
    const adm = await admin(db);
    await grantDiscount(db, { tenantId: a.tenant.id, actorUserId: adm.id, kind: "fixed_price", value: 1000, months: 6, reason: "x" }, NOW);
    await grantDiscount(db, { tenantId: b.tenant.id, actorUserId: adm.id, kind: "percent", value: 50, months: 6, reason: "x" }, NOW);
    const [planA] = await db.select().from(plans).where(eq(plans.id, a.tenant.planId));
    const [planB] = await db.select().from(plans).where(eq(plans.id, b.tenant.planId));
    const expected = before - planA.priceCents - planB.priceCents + 1000 + Math.floor((planB.priceCents * 50 + 50) / 100);
    expect((await getPlatformMetrics(db, NOW)).mrrCents).toBe(expected);
  });

  it("MRR volta ao preço de tabela depois que o desconto termina", async () => {
    const db = await createTestDb();
    const a = await seedPlatformTenant(db, { status: "active", plan: "essencial", activatedAt: new Date(NOW.getTime() - DAY) });
    const adm = await admin(db);
    const before = (await getPlatformMetrics(db, NOW)).mrrCents;
    const d = await grantDiscount(db, { tenantId: a.tenant.id, actorUserId: adm.id, kind: "percent", value: 50, months: 6, reason: "x" }, NOW);
    await db.update(billingDiscounts).set({ firstChargeAt: new Date(NOW.getTime() - 200 * DAY_MS), endsAt: new Date(NOW.getTime() - DAY_MS) }).where(eq(billingDiscounts.id, d.id));
    expect((await getPlatformMetrics(db, NOW)).mrrCents).toBe(before);
  });

  it("a exportação inclui o desconto sem o motivo interno nem quem concedeu", async () => {
    const db = await createTestDb();
    const tenant = await seedTenant(db);
    const adm = await admin(db);
    const [owner] = await db.insert(users).values({ name: "Dona", email: "dona@example.com" }).returning();
    await db.insert(memberships).values({ userId: owner.id, tenantId: tenant.id, role: "owner" });
    await grantDiscount(db, { tenantId: tenant.id, actorUserId: adm.id, kind: "percent", value: 20, months: 3, reason: "segredo-interno-do-admin" }, NOW);
    const data = await exportTenantAgenda(db, { userId: owner.id, tenantId: tenant.id });
    expect(data.billingDiscounts).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain("segredo-interno-do-admin");
    expect(JSON.stringify(data.billingDiscounts)).not.toContain(adm.id);
  });

  it("fatura do cartão aprovada pelo Mercado Pago marca a 1ª cobrança do desconto", async () => {
    const db = await createTestDb();
    const tenant = await seedTenant(db);
    const adm = await admin(db);
    const d = await grantDiscount(db, { tenantId: tenant.id, actorUserId: adm.id, kind: "percent", value: 50, months: 3, reason: "x" }, NOW);
    const [plan] = await db.select().from(plans).where(eq(plans.id, tenant.planId));
    const price = Math.floor((plan.priceCents * 50 + 50) / 100);
    const [subscription] = await db.insert(billingSubscriptions).values({ tenantId: tenant.id, planId: tenant.planId, priceCents: price, discountId: d.id }).returning();
    const due = new Date("2030-01-02T00:00:00Z");
    const [invoice] = await db.insert(billingInvoices).values({ tenantId: tenant.id, subscriptionId: subscription.id, providerId: "inv-d", providerStatus: "pending", amountCents: price, dueAt: due }).returning();
    const payment = { id: 55, external_reference: invoice.id, collector_id: 42, live_mode: false, currency_id: "BRL", transaction_amount: price / 100, status: "approved", date_last_updated: "2030-01-02T00:00:00Z", date_approved: "2030-01-02T00:00:00Z" };
    const config = { accessToken: "test", collectorId: "42", liveMode: false, fetcher: async () => new Response(JSON.stringify(payment)) };
    await reconcilePayment(db, "55", config);
    const [row] = await db.select().from(billingDiscounts).where(eq(billingDiscounts.id, d.id));
    expect(row.firstChargeAt?.toISOString()).toBe(due.toISOString());
    expect(row.endsAt).not.toBeNull();
  });
});
