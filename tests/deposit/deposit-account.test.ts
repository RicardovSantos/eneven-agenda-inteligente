import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { depositAccounts, depositSettings } from "@/db/schema";
import type { Db } from "@/db/types";
import { disconnectDepositAccount, getDepositAccount, getValidAccessToken, saveDepositAccount } from "@/server/deposit/accounts";
import { depositFeatureEnabled, mercadoPagoOAuthConfig } from "@/server/deposit/config";
import { MercadoPagoOAuthError, authorizationUrl, codeChallengeS256, exchangeCode, fetchAccountProfile } from "@/server/deposit/mercado-pago-oauth";
import { DEFAULT_DEPOSIT_RULE, DepositSettingsError, depositCentsFor, getDepositRule, parseReaisToCents, saveDepositRule, validateDepositRule } from "@/server/deposit/settings";
import { seedOwnerTenant } from "../helpers/team-fixtures";
import { createTestDb } from "../helpers/test-db";

const config = { clientId: "app-id", clientSecret: "app-secret" };
const NOW = new Date("2030-01-01T12:00:00Z");
const tokens = (over: Partial<{ userId: string; accessToken: string; refreshToken: string; expiresAt: Date }> = {}) => ({
  accessToken: "APP_USR-access-1",
  refreshToken: "TG-refresh-1",
  expiresAt: new Date(NOW.getTime() + 180 * 86_400_000),
  userId: "123",
  liveMode: true,
  ...over,
});

function tokenFetcher(response: () => Response) {
  const calls: { url: string; body: Record<string, string> }[] = [];
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) });
    return response();
  });
  return { fetcher, calls };
}

describe("configuração do sinal", () => {
  it("só liga com o interruptor e as duas credenciais do aplicativo", () => {
    expect(depositFeatureEnabled({})).toBe(false);
    expect(depositFeatureEnabled({ DEPOSIT_ENABLED: "true", MERCADO_PAGO_OAUTH_CLIENT_ID: "a" })).toBe(false);
    expect(depositFeatureEnabled({ DEPOSIT_ENABLED: "false", MERCADO_PAGO_OAUTH_CLIENT_ID: "a", MERCADO_PAGO_OAUTH_CLIENT_SECRET: "b" })).toBe(false);
    expect(depositFeatureEnabled({ DEPOSIT_ENABLED: "true", MERCADO_PAGO_OAUTH_CLIENT_ID: "a", MERCADO_PAGO_OAUTH_CLIENT_SECRET: "b" })).toBe(false);
    expect(depositFeatureEnabled({ DEPOSIT_ENABLED: "true", MERCADO_PAGO_OAUTH_CLIENT_ID: "a", MERCADO_PAGO_OAUTH_CLIENT_SECRET: "b", MERCADO_PAGO_DEPOSIT_WEBHOOK_SECRET: "w" })).toBe(true);
    expect(mercadoPagoOAuthConfig({ MERCADO_PAGO_OAUTH_CLIENT_ID: " a ", MERCADO_PAGO_OAUTH_CLIENT_SECRET: "b" })).toEqual({ clientId: "a", clientSecret: "b" });
  });
});

describe("OAuth do Mercado Pago", () => {
  it("monta a autorização com state, retorno e desafio PKCE S256 (o verificador não vai na URL)", () => {
    const url = authorizationUrl(config, { redirectUri: "https://agenda.eneven.com.br/api/sinal/mercado-pago/retorno", state: "st", codeVerifier: "verificador-secreto" });
    expect(url.origin + url.pathname).toBe("https://auth.mercadopago.com/authorization");
    expect(url.searchParams.get("client_id")).toBe("app-id");
    expect(url.searchParams.get("state")).toBe("st");
    expect(url.searchParams.get("code_challenge")).toBe(codeChallengeS256("verificador-secreto"));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.toString()).not.toContain("verificador-secreto");
    expect(url.toString()).not.toContain("app-secret");
  });

  it("troca o código pelos tokens enviando o verificador", async () => {
    const { fetcher, calls } = tokenFetcher(() => Response.json({ access_token: "at", refresh_token: "rt", expires_in: 15552000, user_id: 987, live_mode: true }));
    const result = await exchangeCode(config, { code: "c", redirectUri: "https://x/r", codeVerifier: "v" }, fetcher, NOW);
    expect(calls[0].url).toBe("https://api.mercadopago.com/oauth/token");
    expect(calls[0].body).toMatchObject({ grant_type: "authorization_code", code: "c", code_verifier: "v", redirect_uri: "https://x/r", client_id: "app-id" });
    expect(result).toEqual({ accessToken: "at", refreshToken: "rt", expiresAt: new Date(NOW.getTime() + 15552000_000), userId: "987", liveMode: true });
  });

  it("separa credencial recusada de falha passageira", async () => {
    await expect(exchangeCode(config, { code: "c", redirectUri: "r", codeVerifier: "v" }, tokenFetcher(() => Response.json({ error: "invalid_grant" }, { status: 400 })).fetcher)).rejects.toMatchObject({ kind: "revoked" });
    await expect(exchangeCode(config, { code: "c", redirectUri: "r", codeVerifier: "v" }, tokenFetcher(() => new Response(null, { status: 503 })).fetcher)).rejects.toMatchObject({ kind: "unavailable" });
    await expect(exchangeCode(config, { code: "c", redirectUri: "r", codeVerifier: "v" }, vi.fn<typeof fetch>(async () => { throw new TypeError("rede"); }))).rejects.toMatchObject({ kind: "unavailable" });
    await expect(exchangeCode(config, { code: "c", redirectUri: "r", codeVerifier: "v" }, tokenFetcher(() => Response.json({ access_token: "at" })).fetcher)).rejects.toBeInstanceOf(MercadoPagoOAuthError);
  });

  it("lê o perfil da conta conectada", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ id: 987, email: "dono@salao.com", nickname: "SALAO" }));
    expect(await fetchAccountProfile("at", fetcher)).toEqual({ id: "987", email: "dono@salao.com", nickname: "SALAO" });
    expect(String(fetcher.mock.calls[0][0])).toBe("https://api.mercadopago.com/users/me");
  });
});

describe("conta que recebe o sinal", () => {
  let db: Db;
  let tenantId: string;
  let ownerId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const t = await seedOwnerTenant(db, "Studio", "dona@studio.com");
    tenantId = t.tenantId;
    ownerId = t.userId;
  });

  const connect = (over = {}) => saveDepositAccount(db, { tenantId, userId: ownerId, tokens: tokens(over), email: "dono@salao.com", nickname: "SALAO" }, NOW);

  it("guarda os tokens cifrados, nunca em texto", async () => {
    await connect();
    const [row] = await db.select().from(depositAccounts).where(eq(depositAccounts.tenantId, tenantId));
    expect(row.accessTokenEnc).not.toContain("APP_USR-access-1");
    expect(row.refreshTokenEnc).not.toContain("TG-refresh-1");
    expect(row.providerUserId).toBe("123");
    expect(await getValidAccessToken(db, tenantId, { config, now: NOW })).toBe("APP_USR-access-1");
  });

  it("reconectar com outra conta troca a conta e desliga o sinal", async () => {
    await connect();
    await saveDepositRule(db, tenantId, { enabled: true, amountType: "percent", percent: 30 }, NOW);
    await connect({ userId: "123" });
    expect((await getDepositRule(db, tenantId)).enabled).toBe(true);
    await connect({ userId: "999" });
    expect((await getDepositAccount(db, tenantId))?.providerUserId).toBe("999");
    expect((await getDepositRule(db, tenantId)).enabled).toBe(false);
  });

  it("renova o token perto de vencer e guarda o novo", async () => {
    await connect({ expiresAt: new Date(NOW.getTime() + 60_000) });
    const { fetcher, calls } = tokenFetcher(() => Response.json({ access_token: "at-2", refresh_token: "rt-2", expires_in: 15552000, user_id: 123 }));
    expect(await getValidAccessToken(db, tenantId, { config, fetcher, now: NOW })).toBe("at-2");
    expect(calls[0].body).toMatchObject({ grant_type: "refresh_token", refresh_token: "TG-refresh-1" });
    const later = new Date(NOW.getTime() + 3_600_000);
    expect(await getValidAccessToken(db, tenantId, { config, fetcher, now: later })).toBe("at-2");
    expect(calls).toHaveLength(1);
  });

  it("credencial recusada pede reconexão; falha passageira não derruba a conta", async () => {
    await connect({ expiresAt: new Date(NOW.getTime() + 60_000) });
    await expect(getValidAccessToken(db, tenantId, { config, fetcher: tokenFetcher(() => new Response(null, { status: 502 })).fetcher, now: NOW })).rejects.toMatchObject({ kind: "unavailable" });
    expect((await getDepositAccount(db, tenantId))?.status).toBe("active");
    await expect(getValidAccessToken(db, tenantId, { config, fetcher: tokenFetcher(() => Response.json({ error: "invalid_grant" }, { status: 400 })).fetcher, now: NOW })).rejects.toMatchObject({ kind: "revoked" });
    expect((await getDepositAccount(db, tenantId))?.status).toBe("needs_reconnect");
    await expect(saveDepositRule(db, tenantId, { enabled: true, amountType: "percent", percent: 30 })).rejects.toBeInstanceOf(DepositSettingsError);
  });

  it("desconectar apaga os tokens e desliga o sinal", async () => {
    await connect();
    await saveDepositRule(db, tenantId, { enabled: true, amountType: "fixed", fixedCents: 2000 }, NOW);
    await disconnectDepositAccount(db, tenantId, NOW);
    expect(await getDepositAccount(db, tenantId)).toBeNull();
    expect(await getDepositRule(db, tenantId)).toEqual({ enabled: false, amountType: "fixed", fixedCents: 2000 });
    await expect(getValidAccessToken(db, tenantId, { config, now: NOW })).rejects.toMatchObject({ kind: "revoked" });
  });

  it("a conexão da aplicação com papel restrito não lê a tabela de contas", async () => {
    await connect();
    await expect(db.transaction(async (tx) => {
      await tx.execute("SET LOCAL ROLE agenda_app");
      return tx.select().from(depositAccounts);
    })).rejects.toThrow();
  });
});

describe("regra do sinal", () => {
  let db: Db;
  let tenantId: string;

  beforeEach(async () => {
    db = await createTestDb();
    tenantId = (await seedOwnerTenant(db, "Studio", "dona@studio.com")).tenantId;
  });

  it("começa desligada e não liga sem conta conectada", async () => {
    expect(await getDepositRule(db, tenantId)).toEqual(DEFAULT_DEPOSIT_RULE);
    await expect(saveDepositRule(db, tenantId, { enabled: true, amountType: "percent", percent: 30 })).rejects.toBeInstanceOf(DepositSettingsError);
    await saveDepositRule(db, tenantId, { enabled: false, amountType: "fixed", fixedCents: 5000 });
    expect(await getDepositRule(db, tenantId)).toEqual({ enabled: false, amountType: "fixed", fixedCents: 5000 });
    const [row] = await db.select().from(depositSettings).where(eq(depositSettings.tenantId, tenantId));
    expect(row.percent).toBeNull();
  });

  it("confere o formulário", () => {
    expect(validateDepositRule({ enabled: true, amountType: "fixed", fixed: "25,50", percent: "" })).toEqual({ enabled: true, amountType: "fixed", fixedCents: 2550 });
    expect(validateDepositRule({ enabled: false, amountType: "percent", fixed: "", percent: "30" })).toEqual({ enabled: false, amountType: "percent", percent: 30 });
    for (const fixed of ["0,99", "abc", "10000,01", "1,999", ""]) {
      expect(() => validateDepositRule({ enabled: true, amountType: "fixed", fixed, percent: "" })).toThrow(DepositSettingsError);
    }
    for (const percent of ["0", "101", "2.5", "x"]) {
      expect(() => validateDepositRule({ enabled: true, amountType: "percent", fixed: "", percent })).toThrow(DepositSettingsError);
    }
    expect(() => validateDepositRule({ enabled: true, amountType: "outro", fixed: "", percent: "" })).toThrow(DepositSettingsError);
  });

  it("lê valores em reais", () => {
    expect(parseReaisToCents("R$ 30")).toBe(3000);
    expect(parseReaisToCents("30.5")).toBe(3050);
    expect(parseReaisToCents("1.000,00")).toBeNull();
  });

  it("calcula o sinal: percentual arredonda para cima, nunca passa do total, abaixo de R$ 1 não cobra", () => {
    expect(depositCentsFor({ enabled: true, amountType: "percent", percent: 30 }, 10_000)).toBe(3000);
    expect(depositCentsFor({ enabled: true, amountType: "percent", percent: 33 }, 1001)).toBe(331);
    expect(depositCentsFor({ enabled: true, amountType: "fixed", fixedCents: 5000 }, 3000)).toBe(3000);
    expect(depositCentsFor({ enabled: true, amountType: "percent", percent: 10 }, 500)).toBe(0);
    expect(depositCentsFor({ enabled: true, amountType: "fixed", fixedCents: 2000 }, 0)).toBe(0);
  });
});
