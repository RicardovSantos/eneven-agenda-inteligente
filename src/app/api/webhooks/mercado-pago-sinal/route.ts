import { getDb } from "@/db/client";
import { verifyMercadoPagoSignature } from "@/server/billing/webhook-signature";
import { depositFeatureEnabled, depositWebhookSecret } from "@/server/deposit/config";
import { handleDepositPaymentNotice } from "@/server/deposit/flow";

export const dynamic = "force-dynamic";

/**
 * Avisos do Mercado Pago sobre os pagamentos do sinal (conta de cada dono). A assinatura é conferida antes de
 * tudo; depois o pagamento é consultado na API com o token do dono, e só isso decide. 503 faz o Mercado Pago
 * reenviar quando não deu para consultar.
 */
export async function POST(request: Request) {
  const secret = depositWebhookSecret();
  if (!depositFeatureEnabled() || !secret) return new Response("Não disponível", { status: 503 });
  const url = new URL(request.url);
  const dataIds = url.searchParams.getAll("data.id");
  if (dataIds.length !== 1) return new Response("Requisição inválida", { status: 400 });
  const ok = verifyMercadoPagoSignature({ signature: request.headers.get("x-signature"), requestId: request.headers.get("x-request-id"), dataId: dataIds[0], secret });
  if (!ok) return new Response("Não autorizado", { status: 401 });
  const raw = await request.text();
  if (raw.length > 16_384) return new Response("Requisição muito grande", { status: 413 });
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return new Response("Requisição inválida", { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return new Response("Requisição inválida", { status: 400 });
  }
  // Outros tipos (ex.: merchant_order) não interessam: o pagamento chega no seu próprio aviso.
  if (body.type !== "payment") return new Response("Ignorado", { status: 200 });
  const userId = typeof body.user_id === "number" || typeof body.user_id === "string" ? String(body.user_id) : "";
  const outcome = await handleDepositPaymentNotice(await getDb(), { paymentId: dataIds[0], userId });
  if (outcome === "retry") return new Response("Tente de novo", { status: 503 });
  return new Response("Recebido", { status: 200 });
}
