"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import {
  calculatePeriod,
  closeCommission,
  createAdvance,
  deleteAdvance,
  FinanceError,
  type FinanceActor,
} from "@/server/finance/closings";
import { createExpense, deleteExpense, updateExpense, type ExpenseInput } from "@/server/finance/expenses";
import { saveCommissionRule } from "@/server/finance/rules";
import { requireOwner } from "@/server/settings/access";
import { SettingsError } from "@/server/settings/errors";

export type FinanceActionResult = { ok: true; message: string } | { ok: false; error: string };

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const GENERIC = "Não foi possível concluir agora. Tente novamente em instantes.";

/** Dinheiro de terceiros: só o proprietário e nunca no modo suporte. O `tenantId` vem da sessão. */
async function owner(): Promise<FinanceActor> {
  const session = await requireOwner();
  if (session.support) throw new SettingsError("forbidden", "Indisponível no modo suporte.");
  return { tenantId: session.tenantId, userId: session.userId, role: "owner" };
}

async function run(label: string, message: string, work: (actor: FinanceActor) => Promise<unknown>): Promise<FinanceActionResult> {
  try {
    await work(await owner());
    revalidatePath("/painel/financeiro", "layout");
    return { ok: true, message };
  } catch (error) {
    if (error instanceof FinanceError || error instanceof SettingsError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: "Dados inválidos. Confira os campos." };
    unstable_rethrow(error);
    console.error(`Falha em ${label}`, error instanceof Error ? error.name : error);
    return { ok: false, error: GENERIC };
  }
}

export async function saveRuleAction(input: { professionalId: string; percent: string; exceptions: Record<string, string> }) {
  return run("salvar comissão", "Comissão salva. Vale para os próximos atendimentos.", async (actor) =>
    saveCommissionRule(await getDb(), actor, {
      professionalId: uuid.parse(input.professionalId),
      percent: input.percent,
      exceptions: Object.fromEntries(Object.entries(input.exceptions).map(([k, v]) => [uuid.parse(k), v])),
    }),
  );
}

export async function calculatePeriodAction(period: { from: string; to: string }) {
  try {
    const actor = await owner();
    const n = await calculatePeriod(await getDb(), actor, { from: day.parse(period.from), to: day.parse(period.to) });
    revalidatePath("/painel/financeiro", "layout");
    return { ok: true, message: n === 0 ? "Nenhum atendimento pendente de cálculo." : `${n} atendimento${n === 1 ? "" : "s"} calculado${n === 1 ? "" : "s"}.` } as const;
  } catch (error) {
    if (error instanceof FinanceError || error instanceof SettingsError) return { ok: false, error: error.message } as const;
    unstable_rethrow(error);
    return { ok: false, error: GENERIC } as const;
  }
}

export async function closeCommissionAction(input: { professionalId: string; from: string; to: string; paidMethod: string | null; note: string }) {
  const parsed = z
    .object({
      professionalId: uuid,
      from: day,
      to: day,
      paidMethod: z.enum(["cash", "pix", "debit", "credit", "other"]).nullable(),
      note: z.string().max(300),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Dados inválidos. Confira os campos." } as const;
  return run("fechar comissão", "Fechamento registrado como pago.", async (actor) => {
    await closeCommission(await getDb(), actor, parsed.data);
  });
}

export async function createAdvanceAction(input: { professionalId: string; amountCents: number; date: string; note: string }) {
  return run("registrar vale", "Vale registrado.", async (actor) => {
    await createAdvance(await getDb(), actor, {
      professionalId: uuid.parse(input.professionalId),
      amountCents: z.number().int().parse(input.amountCents),
      date: day.parse(input.date),
      note: z.string().max(300).parse(input.note) || null,
    });
  });
}

export async function deleteAdvanceAction(advanceId: string) {
  return run("apagar vale", "Vale apagado.", async (actor) => deleteAdvance(await getDb(), actor, uuid.parse(advanceId)));
}

const expenseSchema = z.object({
  description: z.string().max(200),
  category: z.string().max(40),
  amountCents: z.number().int(),
  date: day,
  note: z.string().max(300).nullable(),
});

export async function saveExpenseAction(input: { id: string | null } & ExpenseInput) {
  const parsed = expenseSchema.safeParse(input);
  if (!parsed.success || (input.id !== null && !uuid.safeParse(input.id).success)) {
    return { ok: false, error: "Dados inválidos. Confira os campos." } as const;
  }
  return run("salvar despesa", input.id ? "Despesa atualizada." : "Despesa registrada.", async (actor) => {
    const db = await getDb();
    if (input.id) await updateExpense(db, actor, input.id, parsed.data);
    else await createExpense(db, actor, parsed.data);
  });
}

export async function deleteExpenseAction(id: string) {
  const parsed = uuid.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Despesa não encontrada." } as const;
  return run("apagar despesa", "Despesa apagada.", async (actor) => {
    await deleteExpense(await getDb(), actor, parsed.data);
  });
}
