import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { depositAccounts, depositSettings } from "@/db/schema";
import type { Db } from "@/db/types";
import { createSealer } from "@/server/security/sealed-secret";
import type { MercadoPagoOAuthConfig } from "./config";
import { MercadoPagoOAuthError, refreshTokens, type MercadoPagoTokens } from "./mercado-pago-oauth";

export type DepositAccount = typeof depositAccounts.$inferSelect;

const sealer = createSealer("deposit-mercado-pago-token-v1");
/** Contextos diferentes para os dois tokens: um não abre no lugar do outro. */
const accessContext = (id: string) => `${id}:access`;
const refreshContext = (id: string) => `${id}:refresh`;

/** Renova o token com esta folga antes de vencer. */
const REFRESH_MARGIN_MS = 5 * 60_000;

export async function getDepositAccount(db: Db, tenantId: string): Promise<DepositAccount | null> {
  const [row] = await db.select().from(depositAccounts).where(eq(depositAccounts.tenantId, tenantId)).limit(1);
  return row ?? null;
}

/**
 * Grava (ou refaz) a conta depois da autorização no Mercado Pago. Reconectar com outra conta troca a conta que
 * recebe; nesse caso o sinal é desligado para o dono conferir antes de voltar a cobrar.
 */
export async function saveDepositAccount(
  db: Db,
  input: { tenantId: string; userId: string; tokens: MercadoPagoTokens; email: string | null; nickname: string | null },
  now = new Date(),
): Promise<DepositAccount> {
  const existing = await getDepositAccount(db, input.tenantId);
  const id = existing?.id ?? randomUUID();
  const values = {
    providerUserId: input.tokens.userId,
    accountEmail: input.email,
    accountNickname: input.nickname,
    accessTokenEnc: sealer.seal(accessContext(id), input.tokens.accessToken),
    refreshTokenEnc: sealer.seal(refreshContext(id), input.tokens.refreshToken),
    tokenExpiresAt: input.tokens.expiresAt,
    liveMode: input.tokens.liveMode,
    status: "active",
    lastError: null,
    connectedByUserId: input.userId,
    updatedAt: now,
  };
  if (existing) {
    const accountChanged = existing.providerUserId !== input.tokens.userId;
    return db.transaction(async (tx) => {
      const [row] = await tx.update(depositAccounts).set(values).where(eq(depositAccounts.id, id)).returning();
      if (accountChanged) await tx.update(depositSettings).set({ enabled: false, updatedAt: now }).where(eq(depositSettings.tenantId, input.tenantId));
      return row;
    });
  }
  const [row] = await db.insert(depositAccounts).values({ id, tenantId: input.tenantId, ...values, createdAt: now }).returning();
  return row;
}

/**
 * Desconecta: apaga os tokens e desliga o sinal. O Mercado Pago não tem rota para a plataforma retirar a
 * autorização; o dono pode retirá-la também no próprio Mercado Pago.
 */
export async function disconnectDepositAccount(db: Db, tenantId: string, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(depositSettings).set({ enabled: false, updatedAt: now }).where(eq(depositSettings.tenantId, tenantId));
    await tx.delete(depositAccounts).where(eq(depositAccounts.tenantId, tenantId));
  });
}

/**
 * Token de acesso válido para criar cobranças em nome do dono, renovando antes de vencer. A chamada de rede fica
 * fora de transação. Falha passageira lança `unavailable` (tentar de novo depois); só a credencial recusada
 * marca a conta como "precisa reconectar".
 */
export async function getValidAccessToken(
  db: Db,
  tenantId: string,
  deps: { config: MercadoPagoOAuthConfig; fetcher?: typeof fetch; now?: Date },
): Promise<string> {
  const now = deps.now ?? new Date();
  const account = await getDepositAccount(db, tenantId);
  if (!account || account.status !== "active") throw new MercadoPagoOAuthError("revoked", "Conta do Mercado Pago não conectada.");
  if (account.tokenExpiresAt.getTime() - now.getTime() > REFRESH_MARGIN_MS) {
    return sealer.open(accessContext(account.id), account.accessTokenEnc);
  }
  let tokens: MercadoPagoTokens;
  try {
    tokens = await refreshTokens(deps.config, sealer.open(refreshContext(account.id), account.refreshTokenEnc), deps.fetcher, now);
  } catch (error) {
    if (error instanceof MercadoPagoOAuthError && error.kind === "revoked") {
      await db.update(depositAccounts)
        .set({ status: "needs_reconnect", lastError: "O Mercado Pago recusou o acesso. Reconecte a conta.", updatedAt: now })
        .where(eq(depositAccounts.id, account.id));
    }
    throw error;
  }
  await db.update(depositAccounts).set({
    accessTokenEnc: sealer.seal(accessContext(account.id), tokens.accessToken),
    refreshTokenEnc: sealer.seal(refreshContext(account.id), tokens.refreshToken),
    tokenExpiresAt: tokens.expiresAt,
    lastError: null,
    updatedAt: now,
  }).where(eq(depositAccounts.id, account.id));
  return tokens.accessToken;
}
