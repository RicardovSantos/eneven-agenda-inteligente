"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getDb } from "@/db/client";
import { saveFinanceFlags } from "@/server/finance/settings";
import { requireOwner } from "@/server/settings/access";
import { SettingsError } from "@/server/settings/errors";

export type FinanceFormState = { message?: string; error?: string; at?: number };

/** Só o proprietário, fora do modo suporte. O `tenantId` vem sempre da sessão. */
export async function saveFinanceSettingsAction(_previous: FinanceFormState, form: FormData): Promise<FinanceFormState> {
  try {
    const session = await requireOwner();
    if (session.support) throw new SettingsError("forbidden", "Indisponível no modo suporte.");
    await saveFinanceFlags(await getDb(), session.tenantId, {
      paymentsEnabled: form.get("payments") === "true",
      commissionsEnabled: form.get("commissions") === "true",
      expensesEnabled: form.get("expenses") === "true",
    });
    // Muda o menu (item Financeiro), a folha do "Atendido" e a tela da equipe.
    revalidatePath("/painel", "layout");
    return { message: "Alterações salvas", at: Date.now() };
  } catch (error) {
    if (error instanceof SettingsError) return { error: error.message, at: Date.now() };
    unstable_rethrow(error);
    console.error("Falha ao salvar o financeiro", error);
    return { error: "Não foi possível salvar agora. Tente novamente em instantes.", at: Date.now() };
  }
}
