import { createHash } from "node:crypto";
import type { MercadoPagoOAuthConfig } from "./config";

const AUTH_URL = "https://auth.mercadopago.com/authorization";
const API = "https://api.mercadopago.com";

export type MercadoPagoTokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  userId: string;
  liveMode: boolean;
};

/**
 * `revoked`: o Mercado Pago recusou a credencial (400/401/403) — o dono precisa reconectar.
 * `unavailable`: falha passageira (rede, 5xx, 429) — tentar de novo depois, sem derrubar a conexão.
 */
export class MercadoPagoOAuthError extends Error {
  constructor(readonly kind: "revoked" | "unavailable", message: string) {
    super(message);
    this.name = "MercadoPagoOAuthError";
  }
}

/** PKCE S256: o desafio vai na URL; o verificador, só na troca do código (fica num cookie do navegador do dono). */
export function codeChallengeS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function authorizationUrl(config: MercadoPagoOAuthConfig, input: { redirectUri: string; state: string; codeVerifier: string }): URL {
  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("platform_id", "mp");
  url.searchParams.set("state", input.state);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("code_challenge", codeChallengeS256(input.codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  return url;
}

async function post(path: string, body: Record<string, string>, fetcher: typeof fetch): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetcher(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
  } catch {
    throw new MercadoPagoOAuthError("unavailable", "Mercado Pago indisponível.");
  }
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    throw new MercadoPagoOAuthError("revoked", `Mercado Pago recusou a credencial (HTTP ${response.status}).`);
  }
  if (!response.ok) throw new MercadoPagoOAuthError("unavailable", `Mercado Pago indisponível (HTTP ${response.status}).`);
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new MercadoPagoOAuthError("unavailable", "Resposta inválida do Mercado Pago.");
  return data as Record<string, unknown>;
}

function parseTokens(data: Record<string, unknown>, now: Date): MercadoPagoTokens {
  const { access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn, user_id: userId, live_mode: liveMode } = data;
  if (typeof accessToken !== "string" || !accessToken || typeof refreshToken !== "string" || !refreshToken || typeof expiresIn !== "number" || expiresIn <= 0 || (typeof userId !== "number" && typeof userId !== "string")) {
    throw new MercadoPagoOAuthError("unavailable", "Resposta inválida do Mercado Pago.");
  }
  return { accessToken, refreshToken, expiresAt: new Date(now.getTime() + expiresIn * 1000), userId: String(userId), liveMode: liveMode === true };
}

/** Troca o código da volta do Mercado Pago pelos tokens do dono. */
export async function exchangeCode(config: MercadoPagoOAuthConfig, input: { code: string; redirectUri: string; codeVerifier: string }, fetcher: typeof fetch = fetch, now = new Date()): Promise<MercadoPagoTokens> {
  const data = await post("/oauth/token", {
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
  }, fetcher);
  return parseTokens(data, now);
}

/** Renova o token de acesso sem o dono precisar entrar de novo. */
export async function refreshTokens(config: MercadoPagoOAuthConfig, refreshToken: string, fetcher: typeof fetch = fetch, now = new Date()): Promise<MercadoPagoTokens> {
  const data = await post("/oauth/token", {
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  }, fetcher);
  return parseTokens(data, now);
}

/** E-mail e apelido da conta conectada, só para mostrar ao dono qual conta recebe o sinal. */
export async function fetchAccountProfile(accessToken: string, fetcher: typeof fetch = fetch): Promise<{ id: string; email: string | null; nickname: string | null }> {
  let response: Response;
  try {
    response = await fetcher(`${API}/users/me`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
  } catch {
    throw new MercadoPagoOAuthError("unavailable", "Mercado Pago indisponível.");
  }
  if (response.status === 401 || response.status === 403) throw new MercadoPagoOAuthError("revoked", `Mercado Pago recusou a credencial (HTTP ${response.status}).`);
  if (!response.ok) throw new MercadoPagoOAuthError("unavailable", `Mercado Pago indisponível (HTTP ${response.status}).`);
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!data || (typeof data.id !== "number" && typeof data.id !== "string")) throw new MercadoPagoOAuthError("unavailable", "Resposta inválida do Mercado Pago.");
  return {
    id: String(data.id),
    email: typeof data.email === "string" && data.email ? data.email : null,
    nickname: typeof data.nickname === "string" && data.nickname ? data.nickname : null,
  };
}
