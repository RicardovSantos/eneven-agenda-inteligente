"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getDb } from "@/db/client";
import { AnamnesisError } from "@/lib/anamnesis";
import { saveAnamnesisConfig } from "@/server/anamnesis";
import { requireOwner } from "@/server/settings/access";
import { SettingsError } from "@/server/settings/errors";

export type AnamnesisFormState = { message?: string; error?: string; at?: number };

/** Só o proprietário, fora do modo suporte (o modelo orienta dado de saúde). O `tenantId` vem da sessão. */
export async function saveAnamnesisSettingsAction(_previous: AnamnesisFormState, form: FormData): Promise<AnamnesisFormState> {
  try {
    const session = await requireOwner();
    if (session.support) throw new SettingsError("forbidden", "Indisponível no modo suporte.");
    let fields: unknown;
    try {
      fields = JSON.parse(String(form.get("fields") ?? "[]"));
    } catch {
      throw new AnamnesisError("validation", "Modelo da ficha inválido.");
    }
    await saveAnamnesisConfig(
      await getDb(),
      { tenantId: session.tenantId, userId: session.userId, role: "owner" },
      { enabled: form.get("enabled") === "true", fields },
    );
    revalidatePath("/painel", "layout");
    return { message: "Alterações salvas", at: Date.now() };
  } catch (error) {
    if (error instanceof SettingsError || error instanceof AnamnesisError) return { error: error.message, at: Date.now() };
    unstable_rethrow(error);
    console.error("Falha ao salvar a ficha de anamnese", error instanceof Error ? error.name : error);
    return { error: "Não foi possível salvar agora. Tente novamente em instantes.", at: Date.now() };
  }
}
