"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getDb } from "@/db/client";
import { disconnectDepositAccount } from "@/server/deposit/accounts";
import { depositFeatureEnabled } from "@/server/deposit/config";
import { DepositSettingsError, saveDepositRule, validateDepositRule } from "@/server/deposit/settings";
import { requireOwner } from "@/server/settings/access";
import { SettingsError } from "@/server/settings/errors";

export type DepositFormState = { message?: string; error?: string; fieldErrors?: Record<string, string>; at?: number };

const PATH = "/painel/configuracoes/sinal";
const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

/** Só o proprietário, fora do modo suporte (é dado de recebimento). O `tenantId` vem sempre da sessão. */
async function owner() {
  const session = await requireOwner();
  if (session.support) throw new SettingsError("forbidden", "Indisponível no modo suporte.");
  return session;
}

export async function saveDepositRuleAction(_previous: DepositFormState, form: FormData): Promise<DepositFormState> {
  try {
    const session = await owner();
    if (!depositFeatureEnabled()) return { error: "O sinal ainda não está disponível.", at: Date.now() };
    const rule = validateDepositRule({
      enabled: text(form, "enabled") === "true",
      amountType: text(form, "amountType"),
      fixed: text(form, "fixed"),
      percent: text(form, "percent"),
    });
    await saveDepositRule(await getDb(), session.tenantId, rule);
    revalidatePath(PATH);
    return { message: "Alterações salvas", at: Date.now() };
  } catch (error) {
    if (error instanceof DepositSettingsError) return { fieldErrors: error.fieldErrors, at: Date.now() };
    if (error instanceof SettingsError) return { error: error.message, at: Date.now() };
    unstable_rethrow(error);
    console.error("Falha ao salvar o sinal", error);
    return { error: "Não foi possível salvar agora. Tente novamente em instantes.", at: Date.now() };
  }
}

/** Apaga os tokens do Mercado Pago e desliga o sinal. */
export async function disconnectDepositAction(): Promise<void> {
  const session = await owner();
  await disconnectDepositAccount(await getDb(), session.tenantId);
  revalidatePath(PATH);
}
