import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { MonthSwitcher } from "@/components/dashboard/month-switcher";
import { SummaryScreen } from "@/components/finance/summary-screen";
import { parseMonthParam } from "@/lib/dashboard-view";
import { localDateOf } from "@/server/agenda/time";
import { getFinanceSummary } from "@/server/finance/summary";
import { keepMonth } from "@/lib/dashboard-view";
import { getFinanceFlags } from "@/server/finance/settings";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Resumo financeiro" };

export default async function ResumoPage({ searchParams }: PageProps<"/painel/financeiro">) {
  const { session, timezone } = await requirePanelRole(["owner"]);
  const mes = (await searchParams).mes;
  const db = await getDb();
  const flags = await getFinanceFlags(db, session.tenantId);
  if (!flags.expensesEnabled) redirect(flags.commissionsEnabled ? `/painel/financeiro/comissoes${keepMonth(mes)}` : "/painel/configuracoes/financeiro");

  const month = parseMonthParam((await searchParams).mes, localDateOf(new Date(), timezone).slice(0, 7));
  const summary = await getFinanceSummary(db, { tenantId: session.tenantId, userId: session.userId, role: "owner" }, month);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[1.75rem] font-semibold">Resumo do mês</h1>
        <MonthSwitcher month={month} />
      </header>
      <SummaryScreen summary={summary} commissionsEnabled={flags.commissionsEnabled} paymentsEnabled={flags.paymentsEnabled || flags.commissionsEnabled} />
    </div>
  );
}
