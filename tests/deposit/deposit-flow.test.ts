import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookingDeposits, bookings, tenantNotificationSettings, whatsappQueue } from "@/db/schema";
import type { Db } from "@/db/types";
import { cancelBooking, createBooking } from "@/server/agenda/bookings";
import { saveDepositAccount } from "@/server/deposit/accounts";
import {
  applyDepositPayment,
  depositOptionsFor,
  getDepositByBooking,
  handleDepositPaymentNotice,
  refreshDepositFromPage,
  runDepositCycle,
  startDepositCharges,
} from "@/server/deposit/flow";
import { mercadoPagoDate, paymentMatchesDeposit, type MercadoPagoPayment } from "@/server/deposit/mercado-pago-payments";
import { saveDepositRule } from "@/server/deposit/settings";
import { bookPublic } from "@/server/public/booking";
import { getManageView } from "@/server/public/manage";
import { resetRateLimitsForTests } from "@/server/security/limits";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";
import { createTestDb } from "../helpers/test-db";

const NOW = new Date("2030-01-01T12:00:00.000Z");
const MONDAY_10 = new Date("2030-01-07T10:00:00.000-03:00");
const MIN = 60_000;
const config = { clientId: "app-id", clientSecret: "app-secret" };
const ENV = { DEPOSIT_ENABLED: "true", MERCADO_PAGO_OAUTH_CLIENT_ID: "app-id", MERCADO_PAGO_OAUTH_CLIENT_SECRET: "app-secret", MERCADO_PAGO_DEPOSIT_WEBHOOK_SECRET: "whsec" };
const SELLER = "555";

type Call = { method: string; url: string; body: unknown; headers: Record<string, string> };

/** Mercado Pago simulado: guarda as chamadas e responde conforme o cenário. */
function fakeMp(scenario: { payments?: Array<Partial<Record<string, unknown>>>; search?: "ok" | "down"; pix?: "ok" | "fail"; card?: "ok" | "fail" } = {}) {
  const calls: Call[] = [];
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body, headers: (init?.headers ?? {}) as Record<string, string> });
    if (url.endsWith("/v1/payments") && method === "POST") {
      if (scenario.pix === "fail") return new Response(null, { status: 500 });
      return Response.json({ id: 9001, status: "pending", point_of_interaction: { transaction_data: { qr_code: "00020126PIXCODE", qr_code_base64: "iVBORw0" } } });
    }
    if (url.endsWith("/checkout/preferences")) {
      if (scenario.card === "fail") return new Response(null, { status: 500 });
      return Response.json({ id: "pref-1", init_point: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref-1" });
    }
    if (url.includes("/v1/payments/search")) {
      if (scenario.search === "down") return new Response(null, { status: 503 });
      return Response.json({ results: scenario.payments ?? [] });
    }
    const single = url.match(/\/v1\/payments\/(\d+)$/);
    if (single && method === "GET") {
      const found = (scenario.payments ?? []).find((p) => String(p.id) === single[1]);
      return found ? Response.json(found) : new Response(null, { status: 404 });
    }
    if (single && method === "PUT") return Response.json({ id: Number(single[1]), status: "cancelled" });
    return new Response(null, { status: 404 });
  });
  return { fetcher, calls };
}

const approved = (depositId: string, amountCents: number, over: Record<string, unknown> = {}) => ({
  id: 7001, status: "approved", currency_id: "BRL", transaction_amount: amountCents / 100, external_reference: depositId, collector_id: Number(SELLER), payment_type_id: "bank_transfer", ...over,
});

let db: Db;
let seed: PublicSeed;

beforeEach(async () => {
  resetRateLimitsForTests();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = await createTestDb();
  seed = await seedBookable(db, { slug: "studio" });
  // Avisos de "agendamento criado" ligados, para conferir quando saem.
  await db.insert(tenantNotificationSettings).values({ tenantId: seed.tenantId, bookingCreated: true });
  await saveDepositAccount(db, {
    tenantId: seed.tenantId,
    userId: seed.ownerId,
    tokens: { accessToken: "owner-at", refreshToken: "owner-rt", expiresAt: new Date(NOW.getTime() + 180 * 86_400_000), userId: SELLER, liveMode: true },
    email: "dono@studio.com",
    nickname: null,
  }, NOW);
  await saveDepositRule(db, seed.tenantId, { enabled: true, amountType: "percent", percent: 30 }, NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function bookWithDeposit(startsAt = MONDAY_10, phone = "11987654321") {
  const deposit = await depositOptionsFor(db, seed.tenantId, NOW, ENV);
  return createBooking(db, seed.tenantId, {
    serviceIds: [seed.serviceIds[0]],
    professionalId: seed.proIds[0],
    startsAt,
    customer: { name: "Paula", phone, email: "paula@exemplo.com" },
    source: "public",
    deposit,
  }, NOW);
}
const statusOf = async (bookingId: string) => (await db.select({ s: bookings.status }).from(bookings).where(eq(bookings.id, bookingId)))[0].s;
const queued = async (bookingId: string) => db.select().from(whatsappQueue).where(eq(whatsappQueue.bookingId, bookingId));
const depositOf = async (bookingId: string) => (await getDepositByBooking(db, seed.tenantId, bookingId))!;

describe("reserva com sinal", () => {
  it("sem o recurso ligado, sem regra ou sem conta ativa: fluxo normal", async () => {
    expect(await depositOptionsFor(db, seed.tenantId, NOW, {})).toBeUndefined();
    await saveDepositRule(db, seed.tenantId, { enabled: false, amountType: "percent", percent: 30 });
    expect(await depositOptionsFor(db, seed.tenantId, NOW, ENV)).toBeUndefined();
  });

  it("nasce aguardando o sinal, ocupa o horário e não avisa ninguém", async () => {
    const result = await bookWithDeposit();
    expect(result.depositId).not.toBeNull();
    expect(await statusOf(result.bookingId)).toBe("awaiting_deposit");
    const deposit = await depositOf(result.bookingId);
    expect(deposit).toMatchObject({ status: "pending", amountCents: 2700, providerUserId: SELLER });
    expect(deposit.expiresAt).toEqual(new Date(NOW.getTime() + 30 * MIN));
    expect(await queued(result.bookingId)).toHaveLength(0);
    // O horário está ocupado para outro cliente.
    await expect(bookWithDeposit(MONDAY_10, "11911112222")).rejects.toMatchObject({ code: "slot_taken" });
  });

  it("agendamento pelo painel nunca pede sinal", async () => {
    const deposit = await depositOptionsFor(db, seed.tenantId, NOW, ENV);
    const result = await createBooking(db, seed.tenantId, { serviceIds: [seed.serviceIds[0]], professionalId: seed.proIds[0], startsAt: MONDAY_10, customer: { name: "Ana", phone: "11955554444" }, source: "panel", deposit }, NOW);
    expect(result.depositId).toBeNull();
    expect(await statusOf(result.bookingId)).toBe("scheduled");
  });
});

describe("cobrança no Mercado Pago", () => {
  it("gera Pix e link do cartão na conta do dono, com idempotência e Pix de 31 min", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    const mp = fakeMp();
    const deposit = await startDepositCharges(db, depositId!, { backUrl: "https://agenda/agendamento/tok" }, { config, fetcher: mp.fetcher, now: NOW });
    expect(deposit).toMatchObject({ pixPaymentId: "9001", pixQrCode: "00020126PIXCODE", cardPreferenceId: "pref-1", chargeError: null });
    const pix = mp.calls.find((c) => c.url.endsWith("/v1/payments"))!;
    expect(pix.headers.Authorization).toBe("Bearer owner-at");
    expect(pix.headers["X-Idempotency-Key"]).toBe(`sinal-pix-${depositId}`);
    expect(pix.body).toMatchObject({ transaction_amount: 27, payment_method_id: "pix", external_reference: depositId, payer: { email: "paula@exemplo.com" }, date_of_expiration: mercadoPagoDate(new Date(NOW.getTime() + 31 * MIN)) });
    const card = mp.calls.find((c) => c.url.endsWith("/checkout/preferences"))!;
    expect(card.body).toMatchObject({ external_reference: depositId, payment_methods: { installments: 1 } });
    // Chamar de novo não gera outra cobrança.
    await startDepositCharges(db, depositId!, { backUrl: "x" }, { config, fetcher: mp.fetcher, now: NOW });
    expect(mp.calls).toHaveLength(2);
    expect((await getManageView(db, "x"))).toBeNull();
    expect((await depositOf(bookingId)).cardCheckoutUrl).toMatch(/^https:\/\//);
  });

  it("uma forma falhando não impede a outra; as duas falhando pede para tentar de novo", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    await startDepositCharges(db, depositId!, { backUrl: "x" }, { config, fetcher: fakeMp({ pix: "fail", card: "fail" }).fetcher, now: NOW });
    expect((await depositOf(bookingId)).chargeError).not.toBeNull();
    await startDepositCharges(db, depositId!, { backUrl: "x" }, { config, fetcher: fakeMp({ card: "fail" }).fetcher, now: NOW });
    const deposit = await depositOf(bookingId);
    expect(deposit.pixPaymentId).toBe("9001");
    expect(deposit.cardPreferenceId).toBeNull();
    expect(deposit.chargeError).toBeNull();
  });

  it("só aceita o pagamento que bate em tudo", () => {
    const deposit = { id: "d1", amountCents: 2700, providerUserId: SELLER };
    const base: MercadoPagoPayment = { id: "1", status: "approved", currency: "BRL", amountCents: 2700, externalReference: "d1", collectorId: SELLER, paymentTypeId: "pix" };
    expect(paymentMatchesDeposit(base, deposit)).toBe(true);
    expect(paymentMatchesDeposit({ ...base, status: "pending" }, deposit)).toBe(false);
    expect(paymentMatchesDeposit({ ...base, amountCents: 100 }, deposit)).toBe(false);
    expect(paymentMatchesDeposit({ ...base, externalReference: "d2" }, deposit)).toBe(false);
    expect(paymentMatchesDeposit({ ...base, collectorId: "999" }, deposit)).toBe(false);
    expect(paymentMatchesDeposit({ ...base, currency: "USD" }, deposit)).toBe(false);
  });
});

describe("confirmação", () => {
  it("pagamento conferido confirma, avisa uma vez e é idempotente", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    const mp = fakeMp({ payments: [approved(depositId!, 2700)] });
    expect(await handleDepositPaymentNotice(db, { paymentId: "7001", userId: SELLER }, { config, fetcher: mp.fetcher, now: NOW })).toBe("processed");
    expect(await statusOf(bookingId)).toBe("scheduled");
    expect(await depositOf(bookingId)).toMatchObject({ status: "approved", paidPaymentId: "7001" });
    expect((await queued(bookingId)).filter((q) => q.templateType === "booking_created")).toHaveLength(1);
    expect(await handleDepositPaymentNotice(db, { paymentId: "7001", userId: SELLER }, { config, fetcher: mp.fetcher, now: NOW })).toBe("processed");
    expect((await queued(bookingId)).filter((q) => q.templateType === "booking_created")).toHaveLength(1);
  });

  it("aviso de outra conta, pagamento com valor errado ou Mercado Pago fora do ar", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    expect(await handleDepositPaymentNotice(db, { paymentId: "7001", userId: "999" }, { config, fetcher: fakeMp().fetcher })).toBe("ignored");
    const wrong = fakeMp({ payments: [approved(depositId!, 2700, { transaction_amount: 1 })] });
    expect(await handleDepositPaymentNotice(db, { paymentId: "7001", userId: SELLER }, { config, fetcher: wrong.fetcher, now: NOW })).toBe("processed");
    expect(await statusOf(bookingId)).toBe("awaiting_deposit");
    const down = vi.fn<typeof fetch>(async () => new Response(null, { status: 502 }));
    expect(await handleDepositPaymentNotice(db, { paymentId: "7001", userId: SELLER }, { config, fetcher: down, now: NOW })).toBe("retry");
  });

  it("a página confere o pagamento quando o aviso não chegou (no máximo a cada 10 s)", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    const none = fakeMp();
    await refreshDepositFromPage(db, await depositOf(bookingId), { config, fetcher: none.fetcher, now: NOW });
    await refreshDepositFromPage(db, await depositOf(bookingId), { config, fetcher: none.fetcher, now: new Date(NOW.getTime() + 5000) });
    expect(none.calls).toHaveLength(1);
    const paid = fakeMp({ payments: [approved(depositId!, 2700)] });
    await refreshDepositFromPage(db, await depositOf(bookingId), { config, fetcher: paid.fetcher, now: new Date(NOW.getTime() + 11_000) });
    expect(await statusOf(bookingId)).toBe("scheduled");
  });
});

describe("prazo e cancelamento", () => {
  const after = (min: number) => new Date(NOW.getTime() + min * MIN);

  it("não pago no prazo: libera o horário, cancela o Pix e não avisa o cliente", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    await startDepositCharges(db, depositId!, { backUrl: "x" }, { config, fetcher: fakeMp().fetcher, now: NOW });
    expect((await runDepositCycle(db, { config, fetcher: fakeMp().fetcher, now: after(10) })).checked).toBe(0);
    const mp = fakeMp();
    expect(await runDepositCycle(db, { config, fetcher: mp.fetcher, now: after(31) })).toMatchObject({ checked: 1, expired: 1 });
    expect(await statusOf(bookingId)).toBe("canceled");
    expect((await depositOf(bookingId)).status).toBe("expired");
    expect(mp.calls.some((c) => c.method === "PUT" && c.url.endsWith("/v1/payments/9001"))).toBe(true);
    expect(await queued(bookingId)).toHaveLength(0);
    // O horário voltou a ficar livre.
    await expect(bookWithDeposit(MONDAY_10, "11911112222")).resolves.toMatchObject({ depositId: expect.any(String) });
  });

  it("confere antes de liberar: pago e o aviso se perdeu, confirma", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    expect(await runDepositCycle(db, { config, fetcher: fakeMp({ payments: [approved(depositId!, 2700)] }).fetcher, now: after(31) })).toMatchObject({ paid: 1, expired: 0 });
    expect(await statusOf(bookingId)).toBe("scheduled");
  });

  it("sem conseguir conferir, adia até 1 h depois do prazo e então libera", async () => {
    const { bookingId } = await bookWithDeposit();
    expect(await runDepositCycle(db, { config, fetcher: fakeMp({ search: "down" }).fetcher, now: after(31) })).toMatchObject({ postponed: 1 });
    expect(await statusOf(bookingId)).toBe("awaiting_deposit");
    expect((await runDepositCycle(db, { config, fetcher: fakeMp({ search: "down" }).fetcher, now: after(33) })).checked).toBe(0);
    expect(await runDepositCycle(db, { config, fetcher: fakeMp({ search: "down" }).fetcher, now: after(95) })).toMatchObject({ expired: 1 });
    expect(await statusOf(bookingId)).toBe("canceled");
  });

  it("pagamento depois do prazo: reativa se o horário ainda está livre", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    await runDepositCycle(db, { config, fetcher: fakeMp().fetcher, now: after(31) });
    const deposit = await depositOf(bookingId);
    const payment: MercadoPagoPayment = { id: "7001", status: "approved", currency: "BRL", amountCents: 2700, externalReference: depositId!, collectorId: SELLER, paymentTypeId: "pix" };
    expect(await applyDepositPayment(db, deposit.id, payment, after(40))).toBe("reactivated");
    expect(await statusOf(bookingId)).toBe("scheduled");
  });

  it("pagamento depois do prazo com o horário já ocupado: só registra para o dono devolver", async () => {
    const { bookingId, depositId } = await bookWithDeposit();
    await runDepositCycle(db, { config, fetcher: fakeMp().fetcher, now: after(31) });
    await createBooking(db, seed.tenantId, { serviceIds: [seed.serviceIds[0]], professionalId: seed.proIds[0], startsAt: MONDAY_10, customer: { name: "Outra", phone: "11933332222" }, source: "panel" }, after(35));
    const payment: MercadoPagoPayment = { id: "7001", status: "approved", currency: "BRL", amountCents: 2700, externalReference: depositId!, collectorId: SELLER, paymentTypeId: "pix" };
    expect(await applyDepositPayment(db, (await depositOf(bookingId)).id, payment, after(40))).toBe("paid_after_cancel");
    expect(await statusOf(bookingId)).toBe("canceled");
    expect((await depositOf(bookingId)).status).toBe("paid_after_cancel");
  });

  it("cliente desiste: libera sem prazo de cancelamento e sem aviso; pago depois, só registra", async () => {
    const { bookingId, depositId } = await bookWithDeposit(new Date(NOW.getTime() + 2 * 3_600_000 + 30 * MIN));
    await cancelBooking(db, seed.tenantId, bookingId, "customer", NOW);
    expect(await statusOf(bookingId)).toBe("canceled");
    expect((await depositOf(bookingId)).status).toBe("canceled");
    expect(await queued(bookingId)).toHaveLength(0);
    const payment: MercadoPagoPayment = { id: "7001", status: "approved", currency: "BRL", amountCents: 2700, externalReference: depositId!, collectorId: SELLER, paymentTypeId: "pix" };
    expect(await applyDepositPayment(db, (await depositOf(bookingId)).id, payment, NOW)).toBe("paid_after_cancel");
  });
});

describe("página pública", () => {
  it("bookPublic reserva com sinal, gera as cobranças e a página mostra o pagamento", async () => {
    for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
    vi.stubGlobal("fetch", fakeMp().fetcher);
    const result = await bookPublic(db, "studio", { serviceIds: [seed.serviceIds[0]], professionalId: "any", startsAt: MONDAY_10.toISOString(), name: "Paula Souza", phone: "(11) 98765-4321", email: "", consent: true }, { ip: "1.1.1.1", now: NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.booking.status).toBe("awaiting_deposit");
    const view = await getManageView(db, result.token, NOW);
    expect(view?.deposit).toMatchObject({ status: "pending", amountCents: 2700, pixQrCode: "00020126PIXCODE" });
    const [row] = await db.select().from(bookingDeposits).where(and(eq(bookingDeposits.tenantId, seed.tenantId)));
    expect(row.pixQrCode).toBe("00020126PIXCODE");
  });
});
