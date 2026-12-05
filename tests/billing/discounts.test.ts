import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { auditLog, billingCharges, billingDiscounts, billingInvoices, billingSubscriptions, memberships, plans, tenants, users } from "@/db/schema";
import { applyChargeState, createCharge } from "@/server/billing/charges";
import { changePlan, DiscountEndsError } from "@/server/billing/change-plan";
import { createSubscription } from "@/server/billing/create-subscription";
import { endActiveDiscount, expireDiscounts, grantDiscount, markDiscountFirstCharge } from "@/server/billing/discounts";
import { seedTenant } from "../helpers/agenda-fixtures";
import { createTestDb } from "../helpers/test-db";

type Db = Awaited<ReturnType<typeof createTestDb>>;

async function setup(db: Db, { planIndex = 1 }: { planIndex?: number } = {}) {
  const allPlans = await db.select().from(plans).orderBy(plans.sortOrder);
  const plan = allPlans[planIndex];
  const tenant = await seedTenant(db);
  await db.update(tenants).set({ status: "active", planId: plan.id }).where(eq(tenants.id, tenant.id));
  const [owner] = await db.insert(users).values({ name: "Dona", email: `d${Math.random()}@example.com`, emailVerifiedAt: new Date() }).returning();
  await db.insert(memberships).values({ tenantId: tenant.id, userId: owner.id, role: "owner" });
  const [admin] = await db.insert(users).values({ name: "Admin", email: `a${Math.random()}@example.com`, emailVerifiedAt: new Date() }).returning();
  return { tenant, owner, admin, plan, allPlans };
}

const NOW = new Date("2026-12-04T12:00:00Z");

describe("conceder preço combinado", () => {
  it("grava o preço fixo no plano atual, com motivo e auditoria", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const discount = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "Cliente fechou por 1 ano" }, NOW);
    expect(discount).toMatchObject({ source: "admin", kind: "fixed_price", value: 5500, planId: s.plan.id, months: 12, status: "active", firstChargeAt: null, endsAt: null });
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "billing.discount_granted"));
    expect(audit).toMatchObject({ tenantId: s.tenant.id, actorUserId: s.admin.id });
  });

  it.each([
    ["sem motivo", { value: 5500, months: 12, reason: "  " }, /motivo/i],
    ["preço acima do plano", { value: 9990, months: 12, reason: "x" }, /menor que o preço do plano/],
    ["preço abaixo do piso", { value: 100, months: 12, reason: "x" }, /R\$ 5,00/],
    ["sem duração", { value: 5500, reason: "x" }, /duração/],
    ["duas durações", { value: 5500, months: 12, endsAt: new Date("2027-12-04T12:00:00Z"), reason: "x" }, /duração/],
    ["duração fora do limite", { value: 5500, months: 37, reason: "x" }, /1 a 36/],
    ["data de fim no passado", { value: 5500, endsAt: new Date("2026-01-01T00:00:00Z"), reason: "x" }, /futura/],
  ])("recusa %s", async (_label, extra, message) => {
    const db = await createTestDb();
    const s = await setup(db);
    await expect(grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", ...extra }, NOW)).rejects.toThrow(message);
    expect(await db.select().from(billingDiscounts)).toHaveLength(0);
  });

  it("percentual vai de 1% a 90%", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    await expect(grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "percent", value: 91, months: 6, reason: "x" }, NOW)).rejects.toThrow(/90%/);
    const ok = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "percent", value: 20, months: 6, reason: "x" }, NOW);
    expect(ok.planId).toBeNull();
  });

  it("só um ativo por estabelecimento: trocar exige confirmação e encerra o anterior", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const first = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "um" }, NOW);
    await expect(grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "percent", value: 10, months: 3, reason: "dois" }, NOW)).rejects.toThrow(/já tem um preço combinado/);
    const second = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "percent", value: 10, months: 3, reason: "dois", replace: true }, NOW);
    const rows = await db.select().from(billingDiscounts);
    expect(rows.find((r) => r.id === first.id)).toMatchObject({ status: "ended", endedReason: "replaced" });
    expect(rows.find((r) => r.id === second.id)?.status).toBe("active");
  });

  it("o banco impede dois descontos ativos mesmo sem passar pela função", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const row = { tenantId: s.tenant.id, source: "admin", kind: "percent", value: 10, months: 3, reason: "x" };
    await db.insert(billingDiscounts).values(row);
    await expect(db.insert(billingDiscounts).values(row)).rejects.toThrow();
  });
});

describe("encerrar, expirar e contar a duração", () => {
  it("revogar muda para revoked e registra o motivo", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "percent", value: 10, months: 3, reason: "x" }, NOW);
    expect(await endActiveDiscount(db, { tenantId: s.tenant.id, reason: "revoked", actorUserId: s.admin.id }, NOW)).not.toBeNull();
    expect((await db.select().from(billingDiscounts))[0]).toMatchObject({ status: "revoked", endedReason: "revoked" });
    expect(await endActiveDiscount(db, { tenantId: s.tenant.id, reason: "revoked" }, NOW)).toBeNull();
  });

  it("a 1ª cobrança paga fixa o início e calcula o fim em meses; repetir não muda nada", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const discount = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "x" }, NOW);
    await db.transaction((tx) => markDiscountFirstCharge(tx, discount.id, new Date("2026-12-10T00:00:00Z")));
    await db.transaction((tx) => markDiscountFirstCharge(tx, discount.id, new Date("2027-03-10T00:00:00Z")));
    const [saved] = await db.select().from(billingDiscounts);
    expect(saved.firstChargeAt).toEqual(new Date("2026-12-10T00:00:00Z"));
    expect(saved.endsAt).toEqual(new Date("2027-12-10T00:00:00Z"));
  });

  it("uma data de fim escolhida pelo admin não é alterada pela 1ª cobrança", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const endsAt = new Date("2027-06-30T00:00:00Z");
    const discount = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "percent", value: 10, endsAt, reason: "x" }, NOW);
    await db.transaction((tx) => markDiscountFirstCharge(tx, discount.id, new Date("2026-12-10T00:00:00Z")));
    expect((await db.select().from(billingDiscounts))[0].endsAt).toEqual(endsAt);
  });

  it("expira o que já passou da data de fim e deixa o resto", async () => {
    const db = await createTestDb();
    const a = await setup(db);
    const b = await setup(db);
    await db.insert(billingDiscounts).values({ tenantId: a.tenant.id, source: "admin", kind: "percent", value: 10, months: 3, endsAt: new Date("2026-12-01T00:00:00Z"), reason: "x" });
    await db.insert(billingDiscounts).values({ tenantId: b.tenant.id, source: "admin", kind: "percent", value: 10, months: 3, endsAt: new Date("2027-12-01T00:00:00Z"), reason: "x" });
    expect(await expireDiscounts(db, NOW)).toBe(1);
    const rows = await db.select().from(billingDiscounts);
    expect(rows.find((r) => r.tenantId === a.tenant.id)).toMatchObject({ status: "ended", endedReason: "expired" });
    expect(rows.find((r) => r.tenantId === b.tenant.id)?.status).toBe("active");
  });
});

describe("a cobrança nasce com o preço combinado", () => {
  it("cartão: o POST para a Mercado Pago leva R$ 55,00 e a foto fica em 5500", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const discount = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "x" }, NOW);
    let sent: Record<string, unknown> = {};
    const fetcher: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      sent = body;
      return Response.json({ id: "sub-55", external_reference: body.external_reference, collector_id: 42, status: "pending", init_point: "https://www.mercadopago.com.br/subscriptions/checkout?id=sub-55", auto_recurring: body.auto_recurring });
    };
    await createSubscription(db, { tenantId: s.tenant.id, planId: s.plan.id, payerEmail: "dona@example.com", backUrl: "https://agenda.eneven.com.br/painel" }, { accessToken: "TEST-example", collectorId: "42", fetcher });
    expect(sent.auto_recurring).toMatchObject({ transaction_amount: 55 });
    expect((await db.select().from(billingSubscriptions))[0]).toMatchObject({ priceCents: 5500, discountId: discount.id });
  });

  it("cartão: se a Mercado Pago responder com o preço cheio, a assinatura é recusada", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "x" }, NOW);
    const fetcher: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      return Response.json({ id: "sub-69", external_reference: body.external_reference, collector_id: 42, status: "pending", init_point: "https://www.mercadopago.com.br/checkout", auto_recurring: { ...body.auto_recurring, transaction_amount: s.plan.priceCents / 100 } });
    };
    await expect(createSubscription(db, { tenantId: s.tenant.id, planId: s.plan.id, payerEmail: "dona@example.com", backUrl: "https://agenda.eneven.com.br/painel" }, { accessToken: "TEST-example", collectorId: "42", fetcher })).rejects.toThrow("revise a ocorrência");
    expect((await db.select().from(billingSubscriptions))[0].providerStatus).toBe("uncertain");
  });

  it("sem desconto, o cartão sai com o preço do plano e sem discountId", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const fetcher: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      return Response.json({ id: "sub-x", external_reference: body.external_reference, collector_id: 42, status: "pending", init_point: "https://www.mercadopago.com.br/checkout", auto_recurring: body.auto_recurring });
    };
    await createSubscription(db, { tenantId: s.tenant.id, planId: s.plan.id, payerEmail: "dona@example.com", backUrl: "https://agenda.eneven.com.br/painel" }, { accessToken: "TEST-example", collectorId: "42", fetcher });
    expect((await db.select().from(billingSubscriptions))[0]).toMatchObject({ priceCents: s.plan.priceCents, discountId: null });
  });

  function providerPix(body: Record<string, unknown>) {
    return { id: 7770001, status: "pending", external_reference: body.external_reference, collector_id: 42, live_mode: false, currency_id: "BRL", transaction_amount: body.transaction_amount, date_last_updated: "2030-01-01T00:00:00Z", point_of_interaction: { transaction_data: { qr_code: "00020126PIX", qr_code_base64: "iVBORw0KGgo=" } } };
  }

  it("Pix: o valor é o do desconto e a cobrança guarda de qual desconto veio", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const discount = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "x" }, NOW);
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      expect(body.transaction_amount).toBe(55);
      return Response.json(providerPix(body));
    });
    const { id } = await createCharge(db, { tenantId: s.tenant.id, ownerUserId: s.owner.id, method: "pix" }, { accessToken: "TEST-example", collectorId: "42", fetcher }, NOW);
    expect((await db.select().from(billingCharges).where(eq(billingCharges.id, id)))[0]).toMatchObject({ amountCents: 5500, discountId: discount.id });
  });

  it("Pix: um mês que começa depois do fim do desconto sai com o preço cheio", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    await db.insert(billingDiscounts).values({ tenantId: s.tenant.id, source: "admin", kind: "fixed_price", value: 5500, planId: s.plan.id, months: 12, firstChargeAt: new Date("2025-12-01T00:00:00Z"), endsAt: new Date("2026-12-10T00:00:00Z"), reason: "x" });
    // Pago até 15/12: o mês novo começa depois de 10/12, fim do desconto.
    await db.update(tenants).set({ paidUntil: new Date("2026-12-15T00:00:00Z") }).where(eq(tenants.id, s.tenant.id));
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => Response.json(providerPix(JSON.parse(String(init?.body)))));
    const { id } = await createCharge(db, { tenantId: s.tenant.id, ownerUserId: s.owner.id, method: "pix" }, { accessToken: "TEST-example", collectorId: "42", fetcher }, NOW);
    expect((await db.select().from(billingCharges).where(eq(billingCharges.id, id)))[0]).toMatchObject({ amountCents: s.plan.priceCents, discountId: null });
  });

  it("Pix pago: a duração do desconto começa a contar no início do mês pago", async () => {
    const db = await createTestDb();
    const s = await setup(db);
    const discount = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "x" }, NOW);
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => Response.json(providerPix(JSON.parse(String(init?.body)))));
    const { id } = await createCharge(db, { tenantId: s.tenant.id, ownerUserId: s.owner.id, method: "pix" }, { accessToken: "TEST-example", collectorId: "42", fetcher }, NOW);
    const paidAt = new Date("2026-12-04T13:00:00Z");
    await applyChargeState(db, { chargeId: id, paymentId: "7770001", provider: "mercadopago", mapped: "approved", updatedAt: paidAt, paidAt, verify: () => true }, paidAt);
    const [saved] = await db.select().from(billingDiscounts).where(eq(billingDiscounts.id, discount.id));
    expect(saved.firstChargeAt).toEqual(paidAt);
    expect(saved.endsAt).toEqual(new Date("2027-12-04T13:00:00Z"));
  });
});

describe("troca de plano com preço combinado", () => {
  const TOKEN = "APP_USR-1-2-3-4";
  const config = (fetcher: typeof fetch) => ({ accessToken: TOKEN, collectorId: "4", live: true, fetcher });

  async function subscribed(db: Db, kind: "fixed_price" | "percent") {
    const s = await setup(db, { planIndex: 1 });
    const discount = await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind, value: kind === "fixed_price" ? 5500 : 20, months: 12, reason: "x" }, NOW);
    const [subscription] = await db.insert(billingSubscriptions).values({ tenantId: s.tenant.id, planId: s.plan.id, priceCents: kind === "fixed_price" ? 5500 : Math.round(s.plan.priceCents * 0.8), discountId: discount.id, providerId: "sub-1", providerStatus: "authorized" }).returning();
    await db.insert(billingInvoices).values({ tenantId: s.tenant.id, subscriptionId: subscription.id, providerId: "inv", paymentId: "pay", providerStatus: "approved", amountCents: subscription.priceCents!, dueAt: new Date("2030-01-10T00:00:00Z"), paidAt: new Date("2030-01-10T00:00:00Z") });
    return { ...s, discount, subscription };
  }
  const remote = (reference: string, priceCents: number) => ({ id: "sub-1", external_reference: reference, collector_id: 4, status: "authorized", auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: priceCents / 100, currency_id: "BRL" } });

  it("preço fixo: pede confirmação antes de trocar e não muda nada sem ela", async () => {
    const db = await createTestDb();
    const s = await subscribed(db, "fixed_price");
    const big = s.allPlans[2];
    const error = await changePlan(db, { tenantId: s.tenant.id, ownerUserId: s.owner.id, planId: big.id }, null).catch((e) => e);
    expect(error).toBeInstanceOf(DiscountEndsError);
    expect((await db.select().from(billingDiscounts))[0].status).toBe("active");
    expect((await db.select().from(tenants).where(eq(tenants.id, s.tenant.id)))[0].planId).toBe(s.plan.id);
  });

  it("preço fixo: com a confirmação o aumento encerra o desconto e cobra o preço cheio do plano novo", async () => {
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("MERCADO_PAGO_LIVE_MODE", "true"); vi.stubEnv("MERCADO_PAGO_ACCESS_TOKEN", TOKEN); vi.stubEnv("MERCADO_PAGO_COLLECTOR_ID", "4");
    const db = await createTestDb();
    const s = await subscribed(db, "fixed_price");
    const big = s.allPlans[2];
    const fetcher = vi.fn(async () => Response.json(remote(s.subscription.id, big.priceCents)));
    await changePlan(db, { tenantId: s.tenant.id, ownerUserId: s.owner.id, planId: big.id, confirmDiscountEnds: true }, config(fetcher as unknown as typeof fetch));
    expect(JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ auto_recurring: { transaction_amount: big.priceCents / 100, currency_id: "BRL" } });
    expect((await db.select().from(billingSubscriptions))[0]).toMatchObject({ planId: big.id, priceCents: big.priceCents, discountId: null });
    expect((await db.select().from(billingDiscounts))[0]).toMatchObject({ status: "ended", endedReason: "plan_changed" });
    vi.unstubAllEnvs();
  });

  it("percentual: acompanha a troca e o plano novo sai com o percentual", async () => {
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("MERCADO_PAGO_LIVE_MODE", "true"); vi.stubEnv("MERCADO_PAGO_ACCESS_TOKEN", TOKEN); vi.stubEnv("MERCADO_PAGO_COLLECTOR_ID", "4");
    const db = await createTestDb();
    const s = await subscribed(db, "percent");
    const big = s.allPlans[2];
    const expected = Math.floor((big.priceCents * 80 + 50) / 100);
    const fetcher = vi.fn(async () => Response.json(remote(s.subscription.id, expected)));
    await changePlan(db, { tenantId: s.tenant.id, ownerUserId: s.owner.id, planId: big.id }, config(fetcher as unknown as typeof fetch));
    expect((await db.select().from(billingSubscriptions))[0]).toMatchObject({ planId: big.id, priceCents: expected, discountId: s.discount.id });
    expect((await db.select().from(billingDiscounts))[0].status).toBe("active");
    vi.unstubAllEnvs();
  });

  it("sem assinatura no cartão, a troca com confirmação encerra o preço fixo na hora", async () => {
    const db = await createTestDb();
    const s = await setup(db, { planIndex: 1 });
    await grantDiscount(db, { tenantId: s.tenant.id, actorUserId: s.admin.id, kind: "fixed_price", value: 5500, months: 12, reason: "x" }, NOW);
    await changePlan(db, { tenantId: s.tenant.id, ownerUserId: s.owner.id, planId: s.allPlans[0].id, confirmDiscountEnds: true }, null);
    expect((await db.select().from(billingDiscounts))[0]).toMatchObject({ status: "ended", endedReason: "plan_changed" });
  });
});
