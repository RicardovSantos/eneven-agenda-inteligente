"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { getDb } from "@/db/client";
import { AnamnesisError } from "@/lib/anamnesis";
import { setAnamnesisEnabled } from "@/server/anamnesis";
import { deleteTemplate, saveTemplate } from "@/server/anamnesis/templates";
import { requireOwner } from "@/server/settings/access";
import { SettingsError } from "@/server/settings/errors";

export type TemplateActionResult = { ok: true; message: string; id?: string } | { ok: false; error: string };

/** Só o proprietário, fora do modo suporte (o modelo orienta dado de saúde). O `tenantId` vem da sessão. */
async function ownerActor() {
  const session = await requireOwner();
  if (session.support) throw new SettingsError("forbidden", "Indisponível no modo suporte.");
  return { tenantId: session.tenantId, userId: session.userId, role: "owner" as const };
}

async function run(work: () => Promise<{ message: string; id?: string }>, logLabel: string): Promise<TemplateActionResult> {
  try {
    const done = await work();
    revalidatePath("/painel", "layout");
    return { ok: true, ...done };
  } catch (error) {
    if (error instanceof SettingsError || error instanceof AnamnesisError) return { ok: false, error: error.message };
    unstable_rethrow(error);
    console.error(logLabel, error instanceof Error ? error.name : error);
    return { ok: false, error: "Não foi possível salvar agora. Tente novamente em instantes." };
  }
}

export async function setAnamnesisEnabledAction(enabled: boolean): Promise<TemplateActionResult> {
  return run(async () => {
    await setAnamnesisEnabled(await getDb(), await ownerActor(), enabled === true);
    return { message: enabled ? "Ficha de anamnese ligada" : "Ficha de anamnese desligada" };
  }, "Falha ao ligar/desligar a ficha de anamnese");
}

export async function saveTemplateAction(input: { id?: string; name: string; fields: unknown }): Promise<TemplateActionResult> {
  return run(async () => {
    const saved = await saveTemplate(await getDb(), await ownerActor(), {
      id: typeof input.id === "string" ? input.id : undefined,
      name: input.name,
      fields: input.fields,
    });
    return { message: "Modelo salvo", id: saved.id };
  }, "Falha ao salvar o modelo de ficha");
}

export async function deleteTemplateAction(id: string): Promise<TemplateActionResult> {
  return run(async () => {
    await deleteTemplate(await getDb(), await ownerActor(), String(id));
    return { message: "Modelo excluído" };
  }, "Falha ao excluir o modelo de ficha");
}
