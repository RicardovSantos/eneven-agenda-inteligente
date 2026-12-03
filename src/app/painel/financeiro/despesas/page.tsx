import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { MonthSwitcher } from "@/components/dashboard/month-switcher";
import { ExpensesScreen } from "@/components/finance/expenses-screen";
import { parseMonthParam } from "@/lib/dashboard-view";
import { localDateOf } from "@/server/agenda/time";
import { listExpenses, monthRange } from "@/server/finance/expenses";
import { keepMonth } from "@/lib/dashboard-view";
import { getFinanceFlags } from "@/server/finance/settings";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Despesas" };

export default async function DespesasPage({ searchParams }: PageProps<"/painel/financeiro/despesas">) {
  const { session, timezone } = await requirePanelRole(["owner"]);
  const mes = (await searchParams).mes;
  const db = await getDb();
  const flags = await getFinanceFlags(db, session.tenantId);
  if (!flags.expensesEnabled) redirect(flags.commissionsEnabled ? `/painel/financeiro/comissoes${keepMonth(mes)}` : "/painel/configuracoes/financeiro");

  const today = localDateOf(new Date(), timezone);
  const month = parseMonthParam((await searchParams).mes, today.slice(0, 7));
  const items = await listExpenses(db, { tenantId: session.tenantId, userId: session.userId, role: "owner" }, month);
  // Dia padrão do formulário: hoje, se estiver dentro do mês; senão o primeiro dia dele.
  const defaultDate = today.startsWith(month) ? today : monthRange(month).from;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[1.75rem] font-semibold">Despesas</h1>
        <MonthSwitcher month={month} />
      </header>
      <ExpensesScreen key={month} items={items} defaultDate={defaultDate} />
    </div>
  );
}
