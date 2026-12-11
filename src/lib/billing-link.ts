/**
 * Link de cobrança para e-mails e mensagens, pensado para o app Android (TWA).
 *
 * O app abre só os endereços que começam com `/painel` (veja `android/twa/twa-manifest.json`), e dentro
 * dele a cobrança fica escondida (política de pagamentos da Google Play). Um e-mail com link direto para
 * `/painel/configuracoes/assinatura` abriria o app e o dono não conseguiria pagar. O endereço abaixo fica
 * fora de `/painel`, então abre no navegador, e então redireciona para a tela de assinatura.
 *
 * O sublinhado é de propósito: o link público de um salão (`/[slug]`) só aceita a-z, 0-9 e hífen, então
 * nenhum salão, hoje ou no futuro, consegue ter este endereço.
 */
export const BILLING_LINK_PATH = "/ir_assinatura";

/** Tela de assinatura do painel (destino do redirecionamento). */
export const BILLING_PAGE_PATH = "/painel/configuracoes/assinatura";
