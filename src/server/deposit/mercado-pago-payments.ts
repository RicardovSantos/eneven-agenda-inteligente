import { MercadoPagoOAuthError } from "./mercado-pago-oauth";

const API = "https://api.mercadopago.com";

/** Pagamento como o Mercado Pago o devolve, só com o que a Agenda confere. */
export type MercadoPagoPayment = {
  id: string;
  status: string;
  currency: string | null;
  amountCents: number | null;
  externalReference: string | null;
  collectorId: string | null;
  paymentTypeId: string | null;
};

export type PixCharge = { paymentId: string; qrCode: string; qrBase64: string | null };
export type CardCheckout = { preferenceId: string; checkoutUrl: string };

/**
 * Data no formato que o Mercado Pago aceita, sempre com o fuso de Brasília explícito (`-03:00`), para não
 * depender do fuso do servidor.
 */
export function mercadoPagoDate(date: Date): string {
  const local = new Date(date.getTime() - 3 * 3_600_000);
  return `${local.toISOString().slice(0, 23)}-03:00`;
}

async function call(token: string, path: string, init: { method?: string; body?: unknown; idempotencyKey?: string }, fetcher: typeof fetch): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetcher(`${API}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.idempotencyKey ? { "X-Idempotency-Key": init.idempotencyKey } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
  } catch {
    throw new MercadoPagoOAuthError("unavailable", "Mercado Pago indisponível.");
  }
  if (response.status === 401 || response.status === 403) throw new MercadoPagoOAuthError("revoked", `Mercado Pago recusou a credencial (HTTP ${response.status}).`);
  if (!response.ok) throw new MercadoPagoOAuthError("unavailable", `Mercado Pago respondeu HTTP ${response.status}.`);
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new MercadoPagoOAuthError("unavailable", "Resposta inválida do Mercado Pago.");
  return data as Record<string, unknown>;
}

const str = (value: unknown): string | null => (typeof value === "string" && value ? value : typeof value === "number" ? String(value) : null);

export function parsePayment(data: Record<string, unknown>): MercadoPagoPayment {
  const id = str(data.id);
  if (!id) throw new MercadoPagoOAuthError("unavailable", "Pagamento sem id.");
  const amount = typeof data.transaction_amount === "number" ? Math.round(data.transaction_amount * 100) : null;
  return {
    id,
    status: typeof data.status === "string" ? data.status : "unknown",
    currency: str(data.currency_id),
    amountCents: amount,
    externalReference: str(data.external_reference),
    collectorId: str(data.collector_id) ?? str((data.collector as Record<string, unknown> | undefined)?.id),
    paymentTypeId: str(data.payment_type_id),
  };
}

/** Pix na conta do dono. A chave de idempotência (id do sinal) faz a segunda tentativa devolver a mesma cobrança. */
export async function createPixCharge(
  token: string,
  input: { depositId: string; amountCents: number; description: string; payerEmail: string; expiresAt: Date; notificationUrl: string },
  fetcher: typeof fetch = fetch,
): Promise<PixCharge> {
  const data = await call(token, "/v1/payments", {
    method: "POST",
    idempotencyKey: `sinal-pix-${input.depositId}`,
    body: {
      transaction_amount: input.amountCents / 100,
      description: input.description,
      payment_method_id: "pix",
      payer: { email: input.payerEmail },
      external_reference: input.depositId,
      notification_url: input.notificationUrl,
      date_of_expiration: mercadoPagoDate(input.expiresAt),
    },
  }, fetcher);
  const payment = parsePayment(data);
  const tx = ((data.point_of_interaction as Record<string, unknown> | undefined)?.transaction_data ?? {}) as Record<string, unknown>;
  const qrCode = str(tx.qr_code);
  if (!qrCode) throw new MercadoPagoOAuthError("unavailable", "Pix sem código.");
  return { paymentId: payment.id, qrCode, qrBase64: str(tx.qr_code_base64) };
}

/**
 * Cartão pela página do Mercado Pago (Checkout Pro): a Agenda nunca toca em dado de cartão. Só cartão de crédito
 * e débito, à vista (Pix tem a tela própria; boleto demora dias e não cabe no prazo).
 */
export async function createCardCheckout(
  token: string,
  input: { depositId: string; amountCents: number; title: string; payerEmail: string | null; expiresAt: Date; now: Date; notificationUrl: string; backUrl: string },
  fetcher: typeof fetch = fetch,
): Promise<CardCheckout> {
  const data = await call(token, "/checkout/preferences", {
    method: "POST",
    idempotencyKey: `sinal-cartao-${input.depositId}`,
    body: {
      items: [{ id: input.depositId, title: input.title, quantity: 1, unit_price: input.amountCents / 100, currency_id: "BRL" }],
      ...(input.payerEmail ? { payer: { email: input.payerEmail } } : {}),
      external_reference: input.depositId,
      notification_url: input.notificationUrl,
      back_urls: { success: input.backUrl, pending: input.backUrl, failure: input.backUrl },
      auto_return: "approved",
      expires: true,
      expiration_date_from: mercadoPagoDate(input.now),
      expiration_date_to: mercadoPagoDate(input.expiresAt),
      payment_methods: {
        excluded_payment_types: [{ id: "ticket" }, { id: "bank_transfer" }, { id: "atm" }],
        installments: 1,
      },
      binary_mode: true,
    },
  }, fetcher);
  const preferenceId = str(data.id);
  const checkoutUrl = str(data.init_point);
  if (!preferenceId || !checkoutUrl || !checkoutUrl.startsWith("https://")) throw new MercadoPagoOAuthError("unavailable", "Preferência sem link.");
  return { preferenceId, checkoutUrl };
}

export async function getPayment(token: string, paymentId: string, fetcher: typeof fetch = fetch): Promise<MercadoPagoPayment> {
  if (!/^\d{1,30}$/.test(paymentId)) throw new MercadoPagoOAuthError("unavailable", "Identificador inválido.");
  return parsePayment(await call(token, `/v1/payments/${paymentId}`, {}, fetcher));
}

/** Pagamentos ligados a um sinal (Pix ou cartão), do mais novo para o mais antigo. */
export async function findPaymentsByReference(token: string, reference: string, fetcher: typeof fetch = fetch): Promise<MercadoPagoPayment[]> {
  const params = new URLSearchParams({ external_reference: reference, sort: "date_created", criteria: "desc", limit: "20" });
  const data = await call(token, `/v1/payments/search?${params}`, {}, fetcher);
  const results = Array.isArray(data.results) ? data.results : [];
  return results.filter((r): r is Record<string, unknown> => !!r && typeof r === "object").map(parsePayment);
}

/** Cancela um Pix ainda não pago (prazo vencido ou desistência). */
export async function cancelPayment(token: string, paymentId: string, fetcher: typeof fetch = fetch): Promise<void> {
  if (!/^\d{1,30}$/.test(paymentId)) return;
  await call(token, `/v1/payments/${paymentId}`, { method: "PUT", body: { status: "cancelled" } }, fetcher);
}

/**
 * O pagamento só vale para o sinal se tudo bater: aprovado, em reais, com o valor exato, a referência do sinal
 * e a conta que recebe. O corpo do aviso nunca é confiado; isto roda sobre a consulta à API.
 */
export function paymentMatchesDeposit(payment: MercadoPagoPayment, deposit: { id: string; amountCents: number; providerUserId: string }): boolean {
  return payment.status === "approved"
    && payment.currency === "BRL"
    && payment.amountCents === deposit.amountCents
    && payment.externalReference === deposit.id
    && (payment.collectorId === null || payment.collectorId === deposit.providerUserId);
}
