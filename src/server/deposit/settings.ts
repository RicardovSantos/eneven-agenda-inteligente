import { eq } from "drizzle-orm";
import { depositSettings } from "@/db/schema";
import type { Db } from "@/db/types";
import { DEPOSIT_FIXED_MAX_CENTS, DEPOSIT_FIXED_MIN_CENTS } from "./config";
import { getDepositAccount } from "./accounts";

export type DepositRule =
  | { enabled: boolean; amountType: "fixed"; fixedCents: number }
  | { enabled: boolean; amountType: "percent"; percent: number };

/** Sem linha gravada: desligado, 30% como sugestão inicial. */
export const DEFAULT_DEPOSIT_RULE: DepositRule = { enabled: false, amountType: "percent", percent: 30 };

export class DepositSettingsError extends Error {
  constructor(readonly fieldErrors: Record<string, string>) {
    super("Dados do sinal inválidos.");
    this.name = "DepositSettingsError";
  }
}

export async function getDepositRule(db: Db, tenantId: string): Promise<DepositRule> {
  const [row] = await db.select().from(depositSettings).where(eq(depositSettings.tenantId, tenantId)).limit(1);
  if (!row) return DEFAULT_DEPOSIT_RULE;
  if (row.amountType === "fixed" && row.fixedCents !== null) return { enabled: row.enabled, amountType: "fixed", fixedCents: row.fixedCents };
  if (row.amountType === "percent" && row.percent !== null) return { enabled: row.enabled, amountType: "percent", percent: row.percent };
  return DEFAULT_DEPOSIT_RULE;
}

/** "25,50" / "25.50" / "R$ 25" -> centavos. Nulo se não for um valor em reais com até 2 casas. */
export function parseReaisToCents(value: string): number | null {
  const cleaned = value.replace(/r\$/i, "").replace(/\s/g, "");
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(/[.,]/);
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** Confere o formulário do dono e devolve a regra pronta para gravar. */
export function validateDepositRule(input: { enabled: boolean; amountType: string; fixed: string; percent: string }): DepositRule {
  if (input.amountType === "fixed") {
    const cents = parseReaisToCents(input.fixed);
    if (cents === null || cents < DEPOSIT_FIXED_MIN_CENTS || cents > DEPOSIT_FIXED_MAX_CENTS) {
      throw new DepositSettingsError({ fixed: "Informe um valor entre R$ 1,00 e R$ 10.000,00." });
    }
    return { enabled: input.enabled, amountType: "fixed", fixedCents: cents };
  }
  if (input.amountType === "percent") {
    const percent = /^\d{1,3}$/.test(input.percent.trim()) ? Number(input.percent.trim()) : NaN;
    if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
      throw new DepositSettingsError({ percent: "Informe um percentual entre 1% e 100%." });
    }
    return { enabled: input.enabled, amountType: "percent", percent };
  }
  throw new DepositSettingsError({ amountType: "Escolha valor fixo ou percentual." });
}

/** Grava a regra. Ligar exige a conta do Mercado Pago conectada e ativa. */
export async function saveDepositRule(db: Db, tenantId: string, rule: DepositRule, now = new Date()): Promise<void> {
  if (rule.enabled) {
    const account = await getDepositAccount(db, tenantId);
    if (!account || account.status !== "active") {
      throw new DepositSettingsError({ enabled: "Conecte a conta do Mercado Pago antes de exigir o sinal." });
    }
  }
  const values = {
    enabled: rule.enabled,
    amountType: rule.amountType,
    fixedCents: rule.amountType === "fixed" ? rule.fixedCents : null,
    percent: rule.amountType === "percent" ? rule.percent : null,
    updatedAt: now,
  };
  await db.insert(depositSettings).values({ tenantId, ...values }).onConflictDoUpdate({ target: depositSettings.tenantId, set: values });
}

/**
 * Valor do sinal para um agendamento de `totalCents`. O sinal nunca passa do total; no percentual arredonda
 * para o centavo de cima. Abaixo de R$ 1,00 (serviço muito barato) não há sinal a cobrar (devolve 0).
 */
export function depositCentsFor(rule: DepositRule, totalCents: number): number {
  if (totalCents <= 0) return 0;
  const raw = rule.amountType === "fixed" ? rule.fixedCents : Math.ceil((totalCents * rule.percent) / 100);
  const cents = Math.min(raw, totalCents);
  return cents < DEPOSIT_FIXED_MIN_CENTS ? 0 : cents;
}
