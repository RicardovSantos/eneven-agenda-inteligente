type Env = Record<string, string | undefined>;

export type MercadoPagoOAuthConfig = { clientId: string; clientSecret: string };

/** Prazo para o cliente pagar o sinal (decisão de 01-12-2026). Casa com a validade mínima do Pix no Mercado Pago. */
export const DEPOSIT_PAYMENT_WINDOW_MIN = 30;

/** Rota de volta do Mercado Pago (precisa estar cadastrada no aplicativo OAuth). */
export const MP_DEPOSIT_CALLBACK_PATH = "/api/sinal/mercado-pago/retorno";

/** Limites do sinal fixo, em centavos. */
export const DEPOSIT_FIXED_MIN_CENTS = 100;
export const DEPOSIT_FIXED_MAX_CENTS = 1_000_000;

/**
 * Credenciais do aplicativo OAuth da Eneven no Mercado Pago (o mesmo aplicativo serve para todos os donos).
 * Só valem juntas: com uma faltando, o recurso fica travado.
 */
export function mercadoPagoOAuthConfig(env: Env = process.env): MercadoPagoOAuthConfig | null {
  const clientId = env.MERCADO_PAGO_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.MERCADO_PAGO_OAUTH_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * O sinal só liga com o interruptor `DEPOSIT_ENABLED=true`, as credenciais do aplicativo OAuth e a assinatura
 * secreta dos avisos. Desligado,
 * a tela em Configurações aparece travada ("Em breve") e nenhum agendamento é afetado.
 */
export function depositFeatureEnabled(env: Env = process.env): boolean {
  return env.DEPOSIT_ENABLED === "true" && mercadoPagoOAuthConfig(env) !== null && Boolean(depositWebhookSecret(env));
}

/** Assinatura secreta dos avisos (webhooks) do aplicativo OAuth no Mercado Pago. */
export function depositWebhookSecret(env: Env = process.env): string | null {
  return env.MERCADO_PAGO_DEPOSIT_WEBHOOK_SECRET?.trim() || null;
}
