"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteExpenseAction, saveExpenseAction, type FinanceActionResult } from "@/app/painel/financeiro/actions";
import { parseMoneyToCents } from "@/components/finance/complete-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { EXPENSE_CATEGORY_LIST, EXPENSE_LABELS, type ExpenseCategory } from "@/lib/expense-categories";
import { formatBRL } from "@/lib/format";

export type ExpenseRow = { id: string; description: string; category: ExpenseCategory; amountCents: number; date: string; note: string | null };

const SECTION = "flex flex-col gap-3 rounded-panel border border-line bg-surface p-4 sm:p-5";
const H2 = "m-0 font-display text-lg font-semibold";
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const toField = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export function ExpensesScreen({ items, defaultDate }: { items: ExpenseRow[]; defaultDate: string }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("rent");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [note, setNote] = useState("");
  const cents = parseMoneyToCents(amount);
  const total = items.reduce((n, i) => n + i.amountCents, 0);
  const byCategory = EXPENSE_CATEGORY_LIST.map((c) => ({ c, cents: items.filter((i) => i.category === c).reduce((n, i) => n + i.amountCents, 0) })).filter((x) => x.cents > 0);

  function run(work: () => Promise<FinanceActionResult>, after?: () => void) {
    start(async () => {
      try {
        const result = await work();
        if (result.ok) {
          toast.show(result.message);
          after?.();
          router.refresh();
        } else toast.show(result.error, "error");
      } catch {
        toast.show("Não foi possível concluir agora. Tente novamente em instantes.", "error");
      }
    });
  }

  function reset() {
    setEditing(null);
    setDescription("");
    setCategory("rent");
    setAmount("");
    setNote("");
    setDate(defaultDate);
  }

  function edit(item: ExpenseRow) {
    setEditing(item);
    setDescription(item.description);
    setCategory(item.category);
    setAmount(toField(item.amountCents));
    setDate(item.date);
    setNote(item.note ?? "");
    document.getElementById("exp-description")?.focus();
  }

  const valid = description.trim() !== "" && cents !== null && cents > 0 && date !== "";

  return (
    <div className="flex flex-col gap-5">
      <section className={SECTION} aria-labelledby="exp-form-title">
        <h2 id="exp-form-title" className={H2}>{editing ? "Editar despesa" : "Nova despesa"}</h2>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || cents === null) return;
            run(() => saveExpenseAction({ id: editing?.id ?? null, description, category, amountCents: cents, date, note: note.trim() || null }), reset);
          }}
        >
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="exp-description">Descrição</Label>
            <Input id="exp-description" value={description} maxLength={120} placeholder="Ex.: Aluguel da sala" onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="exp-category">Categoria</Label>
            <Select id="exp-category" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
              {EXPENSE_CATEGORY_LIST.map((c) => <option key={c} value={c}>{EXPENSE_LABELS[c]}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="exp-amount">Valor (R$)</Label>
            <Input id="exp-amount" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={amount !== "" && cents === null ? true : undefined} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="exp-date">Data</Label>
            <Input id="exp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="exp-note">Observação (opcional)</Label>
            <Input id="exp-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending || !valid}>{editing ? "Salvar alterações" : "Registrar despesa"}</Button>
            {editing ? <Button type="button" variant="outline" disabled={pending} onClick={reset}>Cancelar</Button> : null}
          </div>
        </form>
      </section>

      <section className={SECTION} aria-labelledby="exp-list-title">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="exp-list-title" className={H2}>Despesas do mês</h2>
          <span className="font-semibold tabular-nums">{formatBRL(total)}</span>
        </div>
        {items.length === 0 ? (
          <p className="m-0 text-sm text-ink-muted">Nenhuma despesa neste mês.</p>
        ) : (
          <>
            <ul className="m-0 flex list-none flex-col p-0">
              {items.map((i) => (
                <li key={i.id} className="flex flex-col gap-2 border-t border-line/60 py-3 first:border-t-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words font-semibold">{i.description}</span>
                      <span className="shrink-0 font-semibold tabular-nums sm:hidden">{formatBRL(i.amountCents)}</span>
                    </span>
                    <span className="text-[0.8125rem] text-ink-muted">{ddmm(i.date)} · {EXPENSE_LABELS[i.category]}{i.note ? ` · ${i.note}` : ""}</span>
                  </span>
                  <span className="hidden shrink-0 font-semibold tabular-nums sm:block">{formatBRL(i.amountCents)}</span>
                  <span className="flex shrink-0 gap-2">
                    <Button type="button" variant="outline" disabled={pending} onClick={() => edit(i)} aria-label={`Editar ${i.description}`}>Editar</Button>
                    <Button type="button" variant="outline" disabled={pending} onClick={() => run(() => deleteExpenseAction(i.id), () => { if (editing?.id === i.id) reset(); })} aria-label={`Apagar ${i.description}, ${formatBRL(i.amountCents)}`}>Apagar</Button>
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-1 border-t border-line pt-3">
              <h3 className="m-0 text-sm font-semibold">Por categoria</h3>
              {byCategory.map((x) => (
                <div key={x.c} className="flex justify-between gap-3 text-sm">
                  <span>{EXPENSE_LABELS[x.c]}</span>
                  <span className="tabular-nums">{formatBRL(x.cents)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
