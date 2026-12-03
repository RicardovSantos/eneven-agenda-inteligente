import { and, asc, desc, eq, sql } from "drizzle-orm";
import { EXPENSE_CATEGORIES, expenses } from "@/db/schema";
import type { Db } from "@/db/types";
import { withTenant } from "@/server/tenant-db";
import { EXPENSE_LABELS, type ExpenseCategory } from "@/lib/expense-categories";
import { FinanceError, type FinanceActor } from "./closings";

export { EXPENSE_LABELS, type ExpenseCategory };

export const EXPENSE_MAX_CENTS = 100_000_000; // R$ 1.000.000,00
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

function assertOwner(actor: FinanceActor) {
  if (actor.role !== "owner") throw new FinanceError("Só o proprietário controla as despesas.");
}

/** Primeiro e último dia ("aaaa-mm-dd") de um mês "aaaa-mm". */
export function monthRange(month: string): { from: string; to: string } {
  if (!MONTH.test(month)) throw new FinanceError("Mês inválido.");
  const [y, m] = month.split("-").map(Number);
  if (m < 1 || m > 12) throw new FinanceError("Mês inválido.");
  return { from: `${month}-01`, to: `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}` };
}

export type ExpenseInput = { description: string; category: string; amountCents: number; date: string; note: string | null };

function validate(input: ExpenseInput) {
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (description === "" || description.length > 120) throw new FinanceError("Descreva a despesa em até 120 caracteres.");
  if (!EXPENSE_CATEGORIES.includes(input.category as ExpenseCategory)) throw new FinanceError("Escolha uma categoria da lista.");
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > EXPENSE_MAX_CENTS) {
    throw new FinanceError("Informe um valor entre R$ 0,01 e R$ 1.000.000,00.");
  }
  if (typeof input.date !== "string" || !DAY.test(input.date) || new Date(`${input.date}T00:00:00Z`).toISOString().slice(0, 10) !== input.date) {
    throw new FinanceError("Data inválida.");
  }
  const note = input.note?.trim().slice(0, 300) || null;
  return { description, category: input.category as ExpenseCategory, amountCents: input.amountCents, expenseDate: input.date, note };
}

export type ExpenseItem = { id: string; description: string; category: ExpenseCategory; amountCents: number; date: string; note: string | null };

export async function listExpenses(db: Db, actor: FinanceActor, month: string): Promise<ExpenseItem[]> {
  assertOwner(actor);
  const { from, to } = monthRange(month);
  return withTenant(db, actor.tenantId, async (tx) => {
    const rows = await tx
      .select({ id: expenses.id, description: expenses.description, category: expenses.category, amountCents: expenses.amountCents, date: expenses.expenseDate, note: expenses.note })
      .from(expenses)
      .where(and(eq(expenses.tenantId, actor.tenantId), sql`${expenses.expenseDate} >= ${from}::date`, sql`${expenses.expenseDate} <= ${to}::date`))
      .orderBy(desc(expenses.expenseDate), asc(expenses.description), asc(expenses.id));
    return rows as ExpenseItem[];
  });
}

export async function createExpense(db: Db, actor: FinanceActor, input: ExpenseInput): Promise<void> {
  assertOwner(actor);
  const data = validate(input);
  await withTenant(db, actor.tenantId, (tx) =>
    tx.insert(expenses).values({ tenantId: actor.tenantId, ...data, createdByUserId: actor.userId }),
  );
}

export async function updateExpense(db: Db, actor: FinanceActor, id: string, input: ExpenseInput): Promise<void> {
  assertOwner(actor);
  const data = validate(input);
  await withTenant(db, actor.tenantId, async (tx) => {
    const updated = await tx
      .update(expenses)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(expenses.tenantId, actor.tenantId), eq(expenses.id, id)))
      .returning({ id: expenses.id });
    if (updated.length === 0) throw new FinanceError("Despesa não encontrada.");
  });
}

export async function deleteExpense(db: Db, actor: FinanceActor, id: string): Promise<void> {
  assertOwner(actor);
  await withTenant(db, actor.tenantId, async (tx) => {
    const removed = await tx
      .delete(expenses)
      .where(and(eq(expenses.tenantId, actor.tenantId), eq(expenses.id, id)))
      .returning({ id: expenses.id });
    if (removed.length === 0) throw new FinanceError("Despesa não encontrada.");
  });
}
