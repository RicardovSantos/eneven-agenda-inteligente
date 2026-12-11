import { BILLING_PAGE_PATH } from "@/lib/billing-link";

// Sem dados do usuário nem do banco: só um redirecionamento fixo.
export const dynamic = "force-static";

/**
 * `/ir_assinatura`: atalho para a tela de assinatura que não é capturado pelo app Android (veja
 * `src/lib/billing-link.ts`). O destino é fixo (nenhum parâmetro do pedido é repassado), então não há
 * redirecionamento aberto. Sem sessão, o painel já leva ao login e volta para a tela de assinatura.
 * O endereço de destino é relativo: atrás do proxy da VPS, o host interno do container nunca aparece.
 */
export function GET(): Response {
  return new Response(null, { status: 307, headers: { Location: BILLING_PAGE_PATH, "Cache-Control": "no-store" } });
}
