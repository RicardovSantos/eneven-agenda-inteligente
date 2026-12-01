import { and, asc, eq, isNull, lte, or } from "drizzle-orm";
import { bookingDeposits, bookings, customers, depositAccounts, tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import type { CreateBookingInput } from "@/server/agenda/bookings";
import { isExclusionViolation } from "@/server/db-errors";
import { enqueueTestPushEvent } from "@/server/push/events";
import { withTenant } from "@/server/tenant-db";
import { tryEnqueueBookingEvent } from "@/server/whatsapp/booking-events";
import { getDepositAccount, getValidAccessToken } from "./accounts";
import { DEPOSIT_PAYMENT_WINDOW_MIN, depositFeatureEnabled, mercadoPagoOAuthConfig, type MercadoPagoOAuthConfig } from "./config";
import { MercadoPagoOAuthError } from "./mercado-pago-oauth";
import {
  cancelPayment,
  createCardCheckout,
  createPixCharge,
  findPaymentsByReference,
  getPayment,
  paymentMatchesDeposit,
  type MercadoPagoPayment,
} from "./mercado-pago-payments";
import { depositCentsFor, getDepositRule } from "./settings";

export type BookingDeposit = typeof bookingDeposits.$inferSelect;

export type DepositDeps = { config?: MercadoPagoOAuthConfig; fetcher?: typeof fetch; now?: Date };

const MIN_MS = 60_000;
/** O Pix nasce com 1 min a mais que o nosso prazo (o Mercado Pago exige no mínimo 30 min). */
const PIX_EXTRA_MS = MIN_MS;
/** Sem conseguir conferir o pagamento, a expiração espera até esta folga antes de liberar o horário. */
const EXPIRY_GRACE_MS = 60 * MIN_MS;
const RETRY_MS = 5 * MIN_MS;
/** A página de pagamento consulta o Mercado Pago no máximo a cada 10 s por sinal. */
const PAGE_CHECK_MS = 10_000;

export const DEPOSIT_WEBHOOK_PATH = "/api/webhooks/mercado-pago-sinal";

function configOf(deps: DepositDeps): MercadoPagoOAuthConfig {
  const config = deps.config ?? mercadoPagoOAuthConfig();
  if (!config) throw new MercadoPagoOAuthError("unavailable", "Mercado Pago do sinal não configurado.");
  return config;
}

/** Endereço público (avisos e volta do cartão). O Mercado Pago só aceita aviso em https. */
export function depositBaseUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

/**
 * Sinal a exigir num agendamento pela página pública, ou `undefined` (fluxo normal). Com a conta do Mercado
 * Pago caída, o estabelecimento continua recebendo agendamentos sem sinal: melhor que travar a agenda.
 */
export async function depositOptionsFor(db: Db, tenantId: string, now: Date, env: Record<string, string | undefined> = process.env): Promise<CreateBookingInput["deposit"]> {
  if (!depositFeatureEnabled(env)) return undefined;
  const rule = await getDepositRule(db, tenantId);
  if (!rule.enabled) return undefined;
  const account = await getDepositAccount(db, tenantId);
  if (!account || account.status !== "active") return undefined;
  return {
    amountFor: (totalCents) => depositCentsFor(rule, totalCents),
    providerUserId: account.providerUserId,
    expiresAt: new Date(now.getTime() + DEPOSIT_PAYMENT_WINDOW_MIN * MIN_MS),
  };
}

export async function getDepositByBooking(db: Db, tenantId: string, bookingId: string): Promise<BookingDeposit | null> {
  const [row] = await db.select().from(bookingDeposits)
    .where(and(eq(bookingDeposits.tenantId, tenantId), eq(bookingDeposits.bookingId, bookingId))).limit(1);
  return row ?? null;
}

async function getDeposit(db: Db, depositId: string): Promise<BookingDeposit | null> {
  const [row] = await db.select().from(bookingDeposits).where(eq(bookingDeposits.id, depositId)).limit(1);
  return row ?? null;
}

/**
 * Gera as cobranças (Pix e cartão) de um sinal pendente, na conta do dono. Cada forma é independente: se uma
 * falhar, a outra ainda serve; se as duas falharem, a página oferece tentar de novo. Nunca lança.
 */
export async function startDepositCharges(db: Db, depositId: string, input: { backUrl: string }, deps: DepositDeps = {}): Promise<BookingDeposit | null> {
  const now = deps.now ?? new Date();
  const deposit = await getDeposit(db, depositId);
  if (!deposit || deposit.status !== "pending" || deposit.expiresAt.getTime() <= now.getTime()) return deposit;
  if (deposit.pixPaymentId && deposit.cardPreferenceId) return deposit;
  const [info] = await db.select({ tenantName: tenants.name, email: customers.email })
    .from(bookings)
    .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
    .innerJoin(customers, and(eq(customers.tenantId, bookings.tenantId), eq(customers.id, bookings.customerId)))
    .where(and(eq(bookings.tenantId, deposit.tenantId), eq(bookings.id, deposit.bookingId))).limit(1);
  if (!info) return deposit;

  const base = depositBaseUrl();
  const notificationUrl = `${base}${DEPOSIT_WEBHOOK_PATH}`;
  const title = `Sinal do agendamento - ${info.tenantName}`.slice(0, 120);
  const update: Partial<BookingDeposit> = {};
  let token: string;
  try {
    token = await getValidAccessToken(db, deposit.tenantId, { config: configOf(deps), fetcher: deps.fetcher, now });
  } catch (error) {
    console.error("Sinal: sem acesso à conta do Mercado Pago", error instanceof Error ? error.message : error);
    await db.update(bookingDeposits).set({ chargeError: "Não foi possível gerar o pagamento agora.", updatedAt: now }).where(eq(bookingDeposits.id, deposit.id));
    return getDeposit(db, deposit.id);
  }
  if (!deposit.pixPaymentId) {
    try {
      const pix = await createPixCharge(token, {
        depositId: deposit.id,
        amountCents: deposit.amountCents,
        description: title,
        // O Mercado Pago exige e-mail do pagador no Pix; sem e-mail do cliente vai um endereço da Eneven.
        payerEmail: info.email ?? `sinal+${deposit.id.slice(0, 8)}@eneven.com.br`,
        expiresAt: new Date(deposit.expiresAt.getTime() + PIX_EXTRA_MS),
        notificationUrl,
      }, deps.fetcher);
      Object.assign(update, { pixPaymentId: pix.paymentId, pixQrCode: pix.qrCode, pixQrBase64: pix.qrBase64 });
    } catch (error) {
      console.error("Sinal: falha ao gerar o Pix", error instanceof Error ? error.message : error);
    }
  }
  if (!deposit.cardPreferenceId) {
    try {
      const card = await createCardCheckout(token, {
        depositId: deposit.id,
        amountCents: deposit.amountCents,
        title,
        payerEmail: info.email,
        expiresAt: deposit.expiresAt,
        now,
        notificationUrl,
        backUrl: input.backUrl,
      }, deps.fetcher);
      Object.assign(update, { cardPreferenceId: card.preferenceId, cardCheckoutUrl: card.checkoutUrl });
    } catch (error) {
      console.error("Sinal: falha ao gerar o link do cartão", error instanceof Error ? error.message : error);
    }
  }
  const pixOk = Boolean(deposit.pixPaymentId || update.pixPaymentId);
  const cardOk = Boolean(deposit.cardPreferenceId || update.cardPreferenceId);
  update.chargeError = pixOk || cardOk ? null : "Não foi possível gerar o pagamento agora.";
  await db.update(bookingDeposits).set({ ...update, updatedAt: now }).where(eq(bookingDeposits.id, deposit.id));
  return getDeposit(db, deposit.id);
}

export type ApplyResult = "confirmed" | "reactivated" | "paid_after_cancel" | "already" | "ignored";

/**
 * Aplica um pagamento conferido na API. Idempotente (trava a linha do sinal). Pendente: o agendamento vira
 * "Agendado" e os avisos de agendamento novo saem agora. Prazo vencido (o horário foi liberado por nós):
 * reativa se o horário ainda estiver livre e no futuro; senão, e em agendamento cancelado por alguém, só
 * registra "pago em agendamento cancelado" para o dono devolver.
 */
export async function applyDepositPayment(db: Db, depositId: string, payment: MercadoPagoPayment, now = new Date()): Promise<ApplyResult> {
  const deposit = await getDeposit(db, depositId);
  if (!deposit || !paymentMatchesDeposit(payment, deposit)) return "ignored";
  const result = await withTenant(db, deposit.tenantId, async (tx) => {
    const [locked] = await tx.select().from(bookingDeposits).where(eq(bookingDeposits.id, deposit.id)).limit(1).for("update");
    if (!locked || locked.status === "approved" || locked.status === "paid_after_cancel") return "already" as const;
    const [booking] = await tx.select().from(bookings)
      .where(and(eq(bookings.tenantId, deposit.tenantId), eq(bookings.id, deposit.bookingId))).limit(1).for("update");
    const paid = { paidPaymentId: payment.id, paidMethod: payment.paymentTypeId, paidAt: now, updatedAt: now };
    if (!booking) return "ignored" as const;

    if (locked.status === "pending" && booking.status === "awaiting_deposit") {
      await tx.update(bookings).set({ status: "scheduled", updatedAt: now }).where(eq(bookings.id, booking.id));
      await tx.update(bookingDeposits).set({ status: "approved", ...paid }).where(eq(bookingDeposits.id, locked.id));
      await enqueueTestPushEvent(tx, deposit.tenantId, booking.id, "booking_created", "created", now);
      return "confirmed" as const;
    }

    // Liberado por nós (prazo) e ainda no futuro: tenta devolver o horário ao cliente.
    if (locked.status === "expired" && booking.status === "canceled" && booking.canceledBy === null && booking.startsAt.getTime() > now.getTime()) {
      try {
        await tx.transaction(async (sp) => {
          await sp.update(bookings).set({ status: "scheduled", canceledAt: null, updatedAt: now }).where(eq(bookings.id, booking.id));
        });
        await tx.update(bookingDeposits).set({ status: "approved", ...paid }).where(eq(bookingDeposits.id, locked.id));
        await enqueueTestPushEvent(tx, deposit.tenantId, booking.id, "booking_created", "created", now);
        return "reactivated" as const;
      } catch (error) {
        if (!isExclusionViolation(error)) throw error;
      }
    }
    await tx.update(bookingDeposits).set({ status: "paid_after_cancel", ...paid }).where(eq(bookingDeposits.id, locked.id));
    return "paid_after_cancel" as const;
  });
  if (result === "confirmed" || result === "reactivated") {
    await tryEnqueueBookingEvent(db, deposit.tenantId, deposit.bookingId, "booking_created", "created", now);
  }
  if (result === "paid_after_cancel") console.warn("Sinal pago em agendamento cancelado: o dono precisa devolver pelo Mercado Pago.", deposit.id);
  return result;
}

/** Procura no Mercado Pago um pagamento aprovado do sinal e aplica. Lança `MercadoPagoOAuthError` se não der para conferir. */
export async function checkDepositPayment(db: Db, deposit: BookingDeposit, deps: DepositDeps = {}): Promise<ApplyResult | "unpaid"> {
  const now = deps.now ?? new Date();
  const token = await getValidAccessToken(db, deposit.tenantId, { config: configOf(deps), fetcher: deps.fetcher, now });
  await db.update(bookingDeposits).set({ checkedAt: now }).where(eq(bookingDeposits.id, deposit.id));
  const payments = await findPaymentsByReference(token, deposit.id, deps.fetcher);
  const match = payments.find((p) => paymentMatchesDeposit(p, deposit));
  return match ? applyDepositPayment(db, deposit.id, match, now) : "unpaid";
}

/**
 * Consulta feita pela página de pagamento (o aviso do Mercado Pago pode atrasar ou se perder). Limitada a uma
 * consulta a cada 10 s por sinal; falha de rede só adia.
 */
export async function refreshDepositFromPage(db: Db, deposit: BookingDeposit, deps: DepositDeps = {}): Promise<void> {
  const now = deps.now ?? new Date();
  if (deposit.status !== "pending") return;
  if (deposit.checkedAt && now.getTime() - deposit.checkedAt.getTime() < PAGE_CHECK_MS) return;
  try {
    await checkDepositPayment(db, deposit, deps);
  } catch (error) {
    if (!(error instanceof MercadoPagoOAuthError)) throw error;
  }
}

/** Libera o horário de um sinal não pago. Confere antes; só cancela o que ainda está pendente. */
async function expireDeposit(db: Db, deposit: BookingDeposit, now: Date): Promise<boolean> {
  return withTenant(db, deposit.tenantId, async (tx) => {
    const [locked] = await tx.select().from(bookingDeposits).where(eq(bookingDeposits.id, deposit.id)).limit(1).for("update");
    if (!locked || locked.status !== "pending") return false;
    await tx.update(bookingDeposits).set({ status: "expired", nextCheckAt: null, updatedAt: now }).where(eq(bookingDeposits.id, locked.id));
    await tx.update(bookings).set({ status: "canceled", canceledAt: now, canceledBy: null, updatedAt: now })
      .where(and(eq(bookings.tenantId, deposit.tenantId), eq(bookings.id, deposit.bookingId), eq(bookings.status, "awaiting_deposit")));
    return true;
  });
}

/** Cancela o Pix no Mercado Pago (sem efeito no nosso lado se falhar: um pagamento atrasado ainda é tratado). */
export async function cancelPixBestEffort(db: Db, deposit: BookingDeposit, deps: DepositDeps = {}): Promise<void> {
  if (!deposit.pixPaymentId) return;
  try {
    const token = await getValidAccessToken(db, deposit.tenantId, { config: configOf(deps), fetcher: deps.fetcher, now: deps.now });
    await cancelPayment(token, deposit.pixPaymentId, deps.fetcher);
  } catch (error) {
    console.warn("Sinal: não foi possível cancelar o Pix no Mercado Pago", error instanceof Error ? error.message : error);
  }
}

export type DepositCycleResult = { checked: number; paid: number; expired: number; postponed: number };

/**
 * Rodada da expiração (a cada minuto): sinais pendentes com prazo vencido. Confere o pagamento antes de
 * liberar o horário; sem conseguir conferir, adia (até 1 h depois do prazo). Credencial recusada não tem como
 * conferir: libera.
 */
export async function runDepositCycle(db: Db, deps: DepositDeps = {}): Promise<DepositCycleResult> {
  const now = deps.now ?? new Date();
  const out: DepositCycleResult = { checked: 0, paid: 0, expired: 0, postponed: 0 };
  const due = await db.select().from(bookingDeposits)
    .where(and(eq(bookingDeposits.status, "pending"), lte(bookingDeposits.expiresAt, now), or(isNull(bookingDeposits.nextCheckAt), lte(bookingDeposits.nextCheckAt, now))))
    .orderBy(asc(bookingDeposits.expiresAt)).limit(50);
  for (const deposit of due) {
    out.checked++;
    try {
      const result = await checkDepositPayment(db, deposit, { ...deps, now });
      if (result !== "unpaid") { out.paid++; continue; }
    } catch (error) {
      const transient = !(error instanceof MercadoPagoOAuthError) || error.kind === "unavailable";
      if (transient && now.getTime() - deposit.expiresAt.getTime() < EXPIRY_GRACE_MS) {
        await db.update(bookingDeposits).set({ nextCheckAt: new Date(now.getTime() + RETRY_MS), updatedAt: now }).where(eq(bookingDeposits.id, deposit.id));
        out.postponed++;
        continue;
      }
    }
    if (await expireDeposit(db, deposit, now)) {
      out.expired++;
      await cancelPixBestEffort(db, deposit, { ...deps, now });
    }
  }
  return out;
}

export type WebhookOutcome = "processed" | "ignored" | "retry";

/**
 * Aviso do Mercado Pago sobre um pagamento (assinatura já conferida pela rota). Nunca confia no corpo: acha a
 * conta pelo `user_id`, consulta o pagamento com o token dela e só aplica se o sinal for da mesma conta.
 */
export async function handleDepositPaymentNotice(db: Db, input: { paymentId: string; userId: string }, deps: DepositDeps = {}): Promise<WebhookOutcome> {
  const now = deps.now ?? new Date();
  if (!/^\d{1,30}$/.test(input.paymentId) || !/^\d{1,30}$/.test(input.userId)) return "ignored";
  const accounts = await db.select({ tenantId: depositAccounts.tenantId }).from(depositAccounts)
    .where(and(eq(depositAccounts.providerUserId, input.userId), eq(depositAccounts.status, "active")));
  if (accounts.length === 0) return "ignored";
  let payment: MercadoPagoPayment;
  try {
    const token = await getValidAccessToken(db, accounts[0].tenantId, { config: configOf(deps), fetcher: deps.fetcher, now });
    payment = await getPayment(token, input.paymentId, deps.fetcher);
  } catch (error) {
    if (error instanceof MercadoPagoOAuthError && error.kind === "revoked") return "ignored";
    return "retry";
  }
  if (!payment.externalReference || !/^[0-9a-f-]{36}$/.test(payment.externalReference)) return "ignored";
  const deposit = await getDeposit(db, payment.externalReference);
  if (!deposit || deposit.providerUserId !== input.userId) return "ignored";
  await applyDepositPayment(db, deposit.id, payment, now);
  return "processed";
}

/** Depois de cancelar (cliente ou equipe) um agendamento que esperava o sinal: cancela o Pix no Mercado Pago. */
export async function afterBookingCanceled(db: Db, tenantId: string, bookingId: string, deps: DepositDeps = {}): Promise<void> {
  try {
    const deposit = await getDepositByBooking(db, tenantId, bookingId);
    if (deposit?.status === "canceled") await cancelPixBestEffort(db, deposit, deps);
  } catch (error) {
    console.warn("Sinal: falha ao limpar a cobrança do agendamento cancelado", error instanceof Error ? error.message : error);
  }
}
