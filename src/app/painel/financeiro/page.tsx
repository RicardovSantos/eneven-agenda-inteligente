import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { CommissionsScreen } from "@/components/finance/commissions-screen";
import { MonthSwitcher } from "@/components/dashboard/month-switcher";
import { parseMonthParam } from "@/lib/dashboard-view";
import { localDateOf } from "@/server/agenda/time";
import { listClosings, listOpenAdvances, previewCommissions } from "@/server/finance/closings";
import { listCommissionRules } from "@/server/finance/rules";
import { getFinanceFlags } from "@/server/finance/settings";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Financeiro" };

const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

export default async function FinanceiroPage({ searchParams }: PageProps<"/painel/financeiro">) {
  const { session, timezone } = await requirePanelRole(["owner"]);
  const db = await getDb();
  const flags = await getFinanceFlags(db, session.tenantId);
  if (!flags.commissionsEnabled) redirect("/painel/configuracoes/financeiro");

  const today = localDateOf(new Date(), timezone);
  const month = parseMonthParam((await searchParams).mes, today.slice(0, 7));
  const period = { from: `${month}-01`, to: lastDay(month) };
  const actor = { tenantId: session.tenantId, userId: session.userId, role: "owner" as const };
  const [rows, rules, advances, closings] = await Promise.all([
    previewCommissions(db, actor, period),
    listCommissionRules(db, actor),
    listOpenAdvances(db, actor),
    listClosings(db, actor),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-5">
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
