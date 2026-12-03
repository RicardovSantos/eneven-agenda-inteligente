import { Suspense } from "react";
import { getDb } from "@/db/client";
import { FinanceTabs, type FinanceTab } from "@/components/finance/finance-tabs";
import { getFinanceFlags } from "@/server/finance/settings";
import { requirePanelRole } from "@/server/panel/roles";

export default async function FinanceiroLayout({ children }: LayoutProps<"/painel/financeiro">) {
  const { session } = await requirePanelRole(["owner"]);
  const flags = await getFinanceFlags(await getDb(), session.tenantId);
  const tabs: FinanceTab[] = [];
  if (flags.expensesEnabled) tabs.push({ href: "/painel/financeiro", label: "Resumo" }, { href: "/painel/financeiro/despesas", label: "Despesas" });
  if (flags.commissionsEnabled) tabs.push({ href: "/painel/financeiro/comissoes", label: "Comissões" });
  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4">
      <Suspense fallback={null}>
        <FinanceTabs tabs={tabs} />
      </Suspense>
      {children}
    </div>
  );
}
