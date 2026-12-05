import { and, eq, gt, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { auditLog, billingDiscounts, plans, tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import { activeDiscount, PRICE_FLOOR_CENTS } from "./effective-price";
import { addMonthsUtc } from "./paid-through";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export class DiscountError extends Error {}

export type GrantDiscountInput = {
  tenantId: string;
  actorUserId: string;
  kind: "fixed_price" | "percent";
  /** Centavos (`fixed_price`) ou percentual inteiro de 1 a 90 (`percent`). */
  value: number;
  /** Quantas cobranças têm desconto (1 a 36). Use `endsAt` para uma data fixa de fim. */
  months?: number | null;
  endsAt?: Date | null;
  reason: string;
  /** Troca o desconto ativo, se houver (com confirmação na tela). Sem isto, ter um ativo é erro. */
  replace?: boolean;
};

/**
 * Concede o preço combinado a um estabelecimento (só o admin da plataforma chama, depois de
 * `requireSuperAdminSession()`). O preço fixo vale no plano em que o estabelecimento está agora.
 * Um desconto ativo por estabelecimento; trava por estabelecimento, igual à cobrança.
 */
export async function grantDiscount(db: Db, input: GrantDiscountInput, now = new Date()) {
  const reason = input.reason.trim();
  if (!reason || reason.length > 300) throw new DiscountError("Informe o motivo (até 300 caracteres).");
  if (!Number.isSafeInteger(input.value) || input.value <= 0) throw new DiscountError("Valor inválido.");
  if (input.kind === "percent" && input.value > 90) throw new DiscountError("O percentual vai de 1% a 90%.");
  const months = input.months ?? null;
  const endsAt = input.endsAt ?? null;
  if ((months === null) === (endsAt === null)) throw new DiscountError("Escolha a duração: número de cobranças ou data de fim.");
  if (months !== null && (!Number.isInteger(months) || months < 1 || months > 36)) throw new DiscountError("A duração vai de 1 a 36 cobranças.");
  if (endsAt && (!Number.isFinite(endsAt.getTime()) || endsAt.getTime() <= now.getTime())) throw new DiscountError("A data de fim precisa ser futura.");

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.tenantId}))`);
    const [tenant] = await tx.select({ planId: tenants.planId, status: tenants.status }).from(tenants).where(eq(tenants.id, input.tenantId)).limit(1).for("update");
    if (!tenant) throw new DiscountError("Estabelecimento não encontrado.");
    const [plan] = await tx.select().from(plans).where(eq(plans.id, tenant.planId)).limit(1);
    if (!plan) throw new DiscountError("Plano indisponível.");
    if (input.kind === "fixed_price") {
      if (input.value < PRICE_FLOOR_CENTS) throw new DiscountError("O preço combinado não pode ser menor que R$ 5,00.");
      if (input.value >= plan.priceCents) throw new DiscountError("O preço combinado precisa ser menor que o preço do plano.");
    }
    const [active] = await tx.select({ id: billingDiscounts.id }).from(billingDiscounts)
      .where(and(eq(billingDiscounts.tenantId, input.tenantId), eq(billingDiscounts.status, "active"))).limit(1).for("update");
    if (active) {
      if (!input.replace) throw new DiscountError("Este estabelecimento já tem um preço combinado ativo. Encerre-o ou confirme a troca.");
      await tx.update(billingDiscounts).set({ status: "ended", endedAt: now, endedReason: "replaced" }).where(eq(billingDiscounts.id, active.id));
    }
    const [discount] = await tx.insert(billingDiscounts).values({
      tenantId: input.tenantId, source: "admin", kind: input.kind, value: input.value,
      planId: input.kind === "fixed_price" ? plan.id : null, months, endsAt, reason, createdBy: input.actorUserId,
    }).returning();
    await tx.insert(auditLog).values({
      tenantId: input.tenantId, actorUserId: input.actorUserId, action: "billing.discount_granted",
      details: { discountId: discount.id, kind: input.kind, value: input.value, months, endsAt: endsAt?.toISOString() ?? null, replaced: Boolean(active) },
    });
    return discount;
  });
}

export type EndReason = "expired" | "revoked" | "plan_changed" | "replaced";

/** Encerra o desconto ativo de um estabelecimento (revogar pelo admin = `revoked`). Devolve `null` se não havia. */
export async function endActiveDiscount(db: Db | Tx, input: { tenantId: string; reason: EndReason; actorUserId?: string }, now = new Date()): Promise<{ id: string } | null> {
  const [ended] = await db.update(billingDiscounts)
    .set({ status: input.reason === "revoked" ? "revoked" : "ended", endedAt: now, endedReason: input.reason })
    .where(and(eq(billingDiscounts.tenantId, input.tenantId), eq(billingDiscounts.status, "active")))
    .returning({ id: billingDiscounts.id });
  if (ended) {
    await db.insert(auditLog).values({ tenantId: input.tenantId, actorUserId: input.actorUserId ?? null, action: "billing.discount_ended", details: { discountId: ended.id, reason: input.reason } });
  }
  return ended ?? null;
}

/**
 * Registra o início do período da 1ª cobrança com desconto e, quando a duração é em cobranças, calcula o
 * fim. Idempotente: só grava uma vez, e nunca mexe numa data de fim escolhida pelo admin.
 */
export async function markDiscountFirstCharge(tx: Tx, discountId: string, periodStart: Date): Promise<void> {
  const [discount] = await tx.select().from(billingDiscounts).where(eq(billingDiscounts.id, discountId)).limit(1).for("update");
  if (!discount || discount.firstChargeAt || discount.status !== "active") return;
  const endsAt = discount.endsAt ?? (discount.months ? addMonthsUtc(periodStart, discount.months) : null);
  await tx.update(billingDiscounts).set({ firstChargeAt: periodStart, endsAt }).where(and(eq(billingDiscounts.id, discountId), isNull(billingDiscounts.firstChargeAt)));
}

/** Encerra os descontos cuja data de fim já passou (rodado pelo ciclo de cobrança). */
export async function expireDiscounts(db: Db, now = new Date()): Promise<number> {
  const due = await db.select({ id: billingDiscounts.id, tenantId: billingDiscounts.tenantId }).from(billingDiscounts)
    .where(and(eq(billingDiscounts.status, "active"), isNotNull(billingDiscounts.endsAt), lte(billingDiscounts.endsAt, now)));
  for (const row of due) {
    await db.transaction(async (tx) => {
      const [ended] = await tx.update(billingDiscounts).set({ status: "ended", endedAt: now, endedReason: "expired" })
        .where(and(eq(billingDiscounts.id, row.id), eq(billingDiscounts.status, "active"))).returning({ id: billingDiscounts.id });
      if (ended) await tx.insert(auditLog).values({ tenantId: row.tenantId, action: "billing.discount_ended", details: { discountId: row.id, reason: "expired" } });
    });
  }
  return due.length;
}

/** O preço fixo vale só no plano em que foi combinado: trocar de plano o encerra (o percentual acompanha a troca). */
export async function discountEndedByPlanChange(db: Pick<Db, "select">, tenantId: string, targetPlanId: string) {
  const discount = await activeDiscount(db, tenantId);
  return discount && discount.kind === "fixed_price" && discount.planId !== targetPlanId ? discount : null;
}

const NOTICE_DAYS = 15;

/**
 * E-mail ao dono 15 dias antes do fim do preço combinado. Reserva antes de enviar (um por desconto):
 * se o envio falhar, fica registrado como incerto e não é repetido sozinho.
 */
export async function processDiscountEndingNotices(
  db: Db,
  send: (tenantId: string, info: { kind: "fixed_price" | "percent"; value: number; endsAt: Date }) => Promise<void>,
  now = new Date(),
): Promise<{ sent: number; uncertain: number }> {
  const result = { sent: 0, uncertain: 0 };
  const candidates = await db.select({ id: billingDiscounts.id }).from(billingDiscounts).where(and(
    eq(billingDiscounts.status, "active"), isNull(billingDiscounts.endingNoticeAt),
    gt(billingDiscounts.endsAt, now), lte(billingDiscounts.endsAt, new Date(now.getTime() + NOTICE_DAYS * 86_400_000)),
  )).limit(100);
  for (const candidate of candidates) {
    const [reserved] = await db.update(billingDiscounts).set({ endingNoticeAt: now })
      .where(and(eq(billingDiscounts.id, candidate.id), eq(billingDiscounts.status, "active"), isNull(billingDiscounts.endingNoticeAt)))
      .returning({ tenantId: billingDiscounts.tenantId, kind: billingDiscounts.kind, value: billingDiscounts.value, endsAt: billingDiscounts.endsAt });
    if (!reserved?.endsAt) continue;
    try {
      await send(reserved.tenantId, { kind: reserved.kind as "fixed_price" | "percent", value: reserved.value, endsAt: reserved.endsAt });
      result.sent++;
    } catch {
      result.uncertain++;
    }
  }
  return result;
}
