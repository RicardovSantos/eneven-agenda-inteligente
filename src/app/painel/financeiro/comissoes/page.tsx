import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { CommissionsScreen } from "@/components/finance/commissions-screen";
import { MonthSwitcher } from "@/components/dashboard/month-switcher";
import { parseMonthParam } from "@/lib/dashboard-view";
import { localDateOf } from "@/server/agenda/time";
import { listClosings, listOpenAdvances, previewCommissions } from "@/server/finance/closings";
import { listCommissionRules } from "@/server/finance/rules";
import { monthRange } from "@/server/finance/expenses";
import { keepMonth } from "@/lib/dashboard-view";
import { getFinanceFlags } from "@/server/finance/settings";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Comissões" };


export default async function FinanceiroPage({ searchParams }: PageProps<"/painel/financeiro/comissoes">) {
  const { session, timezone } = await requirePanelRole(["owner"]);
  const mes = (await searchParams).mes;
  const db = await getDb();
  const flags = await getFinanceFlags(db, session.tenantId);
  if (!flags.commissionsEnabled) redirect(flags.expensesEnabled ? `/painel/financeiro${keepMonth(mes)}` : "/painel/configuracoes/financeiro");

  const today = localDateOf(new Date(), timezone);
  const month = parseMonthParam((await searchParams).mes, today.slice(0, 7));
  const period = monthRange(month);
  const actor = { tenantId: session.tenantId, userId: session.userId, role: "owner" as const };
  const [rows, rules, advances, closings] = await Promise.all([
    previewCommissions(db, actor, period),
    listCommissionRules(db, actor),
    listOpenAdvances(db, actor),
    listClosings(db, actor),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[1.75rem] font-semibold">Comissões</h1>
        <MonthSwitcher month={month} />
      </header>
      <CommissionsScreen
        view={{
          period,
          today,
          rows,
          rules,
          advances,
          closings: closings.map((c) => ({ ...c, paidAt: localDateOf(c.paidAt, timezone) })),
        }}
      />
    </div>
  );
}
