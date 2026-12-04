import { and, eq, inArray, sql } from "drizzle-orm";
import { billingSubscriptions, memberships, plans, tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import { effectivePrice } from "./effective-price";
import { assertBillingConfig } from "./mode";
import { assertSandboxAccount } from "./sandbox";
import { validatePendingSubscription } from "./subscription-validation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reserva a assinatura (uma linha `creating`) com todas as checagens: dono, plano atual e ativo, e nenhuma
 * outra assinatura ou tentativa em aberto (de qualquer provedor). Trava por estabelecimento. O provedor
 * fica gravado desde já, para o resto da vida da assinatura.
 */
export async function reserveSubscription(db: Db, input: { tenantId: string; planId: string; ownerUserId?: string }, provider: "mercadopago" | "stripe", now: Date = new Date()) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.tenantId}))`);
    const [tenant] = await tx.select({ id: tenants.id, planId: tenants.planId, status: tenants.status, slug: tenants.slug, trialEndsAt: tenants.trialEndsAt }).from(tenants).where(eq(tenants.id, input.tenantId)).limit(1).for("update");
    if (input.ownerUserId) {
      const [member] = await tx.select({ role: memberships.role }).from(memberships).where(and(eq(memberships.tenantId, input.tenantId), eq(memberships.userId, input.ownerUserId))).limit(1).for("update");
      if (!member || member.role !== "owner") throw new Error("Acesso indisponível.");
    }
    const [plan] = await tx.select().from(plans).where(and(eq(plans.id, input.planId), eq(plans.active, true))).limit(1).for("share");
    if (!tenant || tenant.planId !== input.planId || !["trial", "active", "past_due"].includes(tenant.status) || !plan || plan.priceCents <= 0) throw new Error("Plano indisponível.");
    const [existing] = await tx.select({ id: billingSubscriptions.id }).from(billingSubscriptions)
      .where(and(eq(billingSubscriptions.tenantId, input.tenantId), inArray(billingSubscriptions.providerStatus, ["creating", "uncertain", "pending", "authorized", "paused"]))).limit(1);
    if (existing) throw new Error("Já existe uma assinatura ou tentativa em análise.");
    // Preço combinado: o valor da 1ª cobrança (depois do teste grátis, se houver) fica gravado e é o que o provedor confere.
    const firstChargeAt = tenant.status === "trial" && tenant.trialEndsAt.getTime() > now.getTime() ? tenant.trialEndsAt : now;
    const price = await effectivePrice(tx, input.tenantId, plan, firstChargeAt);
    const [subscription] = await tx.insert(billingSubscriptions).values({ tenantId: input.tenantId, planId: plan.id, provider, priceCents: price.priceCents, discountId: price.discountId, providerStatus: "creating" }).returning({ id: billingSubscriptions.id });
    return { id: subscription.id, priceCents: price.priceCents, name: plan.name, slug: tenant.slug };
  });
}

/**
 * O chamador deve autenticar o dono. `payerEmail` é a conta do Mercado Pago que vai pagar (a
 * Mercado Pago exige um e-mail nesse tipo de assinatura) e pode ser diferente do e-mail de
 * login: quem liga o pagamento ao estabelecimento é a referência (`external_reference` = id da
 * assinatura aqui dentro) e o id da assinatura na Mercado Pago, nunca o e-mail. O título leva
 * o link do estabelecimento para identificar a assinatura no painel da Mercado Pago.
 * `live` é a cobrança real (só em produção).
 */
export async function createSubscription(db: Db, input: {
  tenantId: string; planId: string; payerEmail: string; backUrl: string; ownerUserId?: string;
}, config: { accessToken: string; collectorId: string; live?: boolean; fetcher?: typeof fetch }): Promise<{ checkoutUrl: string }> {
  if (!config.collectorId) throw new Error("Cobrança não configurada.");
  assertBillingConfig(config);
  if (!config.live) await assertSandboxAccount(config.accessToken, config.collectorId, config.fetcher);
  if (!UUID.test(input.tenantId) || !UUID.test(input.planId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.payerEmail) || input.payerEmail.length > 254) throw new Error("Dados inválidos.");
  let back: URL;
  try { back = new URL(input.backUrl); } catch { throw new Error("Endereço de retorno inválido."); }
  if (back.protocol !== "https:" || back.username || back.password) throw new Error("Endereço de retorno inválido.");
  const reserved = await reserveSubscription(db, input, "mercadopago");
  try {
    const response = await (config.fetcher ?? fetch)("https://api.mercadopago.com/preapproval", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${config.accessToken}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ reason: `Eneven - ${reserved.name} · ${reserved.slug}`, external_reference: reserved.id, payer_email: input.payerEmail, auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: reserved.priceCents / 100, currency_id: "BRL" }, back_url: back.toString(), status: "pending" }),
    });
    if (!response.ok) throw new Error("Falha ao criar assinatura.");
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Resposta inválida.");
    const result = validatePendingSubscription(body as Record<string, unknown>, { reference: reserved.id, collectorId: config.collectorId, priceCents: reserved.priceCents });
    const updated = await db.update(billingSubscriptions).set({ providerId: result.id, providerStatus: "pending", checkoutUrl: result.checkoutUrl }).where(and(eq(billingSubscriptions.id, reserved.id), eq(billingSubscriptions.providerStatus, "creating"))).returning({ id: billingSubscriptions.id });
    if (!updated.length) throw new Error("Tentativa indisponível.");
    return { checkoutUrl: result.checkoutUrl };
  } catch {
    // Mesmo um timeout pode ocorrer após o provedor criar a assinatura.
    await db.update(billingSubscriptions).set({ providerStatus: "uncertain" }).where(and(eq(billingSubscriptions.id, reserved.id), eq(billingSubscriptions.providerStatus, "creating")));
    throw new Error("Não foi possível confirmar a criação; revise a ocorrência antes de tentar novamente.");
  }
}
