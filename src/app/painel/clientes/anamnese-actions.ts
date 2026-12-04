"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { AnamnesisError } from "@/lib/anamnesis";
import type { PanelActor } from "@/server/agenda/panel-ops";
import { requireTenantSession } from "@/server/auth/guard";
import { deleteAnamnesis, saveAnamnesis } from "@/server/anamnesis";

export type AnamnesisActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const GENERIC = "Não foi possível concluir agora. Tente novamente em instantes.";
const uuid = z.string().uuid();

/** Dado de saúde: sessão do estabelecimento, nunca no modo suporte. O `tenantId` vem sempre da sessão. */
async function actor(): Promise<PanelActor> {
  const session = await requireTenantSession();
  if (session.support) throw new AnamnesisError("forbidden", "Indisponível no modo suporte.");
  return { tenantId: session.tenantId, userId: session.userId, role: session.role! };
}

async function run(label: string, message: string, work: (a: PanelActor) => Promise<void>): Promise<AnamnesisActionResult> {
  try {
    await work(await actor());
    revalidatePath("/painel/clientes", "layout");
    return { ok: true, message };
  } catch (error) {
    if (error instanceof AnamnesisError) return { ok: false, error: error.message, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) };
    unstable_rethrow(error);
    console.error(`Falha em ${label}`, error instanceof Error ? error.name : error);
    return { ok: false, error: GENERIC };
  }
}

export async function saveAnamnesisAction(customerId: string, answers: unknown, consent: boolean): Promise<AnamnesisActionResult> {
  const id = uuid.safeParse(customerId);
  if (!id.success) return { ok: false, error: "Cliente não encontrado." };
  return run("salvar anamnese", "Ficha salva.", async (a) => {
    await saveAnamnesis(await getDb(), a, id.data, { answers, consent: consent === true });
  });
}

export async function deleteAnamnesisAction(customerId: string): Promise<AnamnesisActionResult> {
  const id = uuid.safeParse(customerId);
  if (!id.success) return { ok: false, error: "Cliente não encontrado." };
  return run("apagar anamnese", "Ficha apagada.", async (a) => {
    await deleteAnamnesis(await getDb(), a, id.data);
  });
}
