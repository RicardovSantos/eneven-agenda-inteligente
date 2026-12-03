import type { Metadata } from "next";
import { FinanceForm } from "@/components/settings/finance-form";
import { SettingsPageShell } from "@/components/settings/settings-nav";
import { getDb } from "@/db/client";
import { getFinanceFlags } from "@/server/finance/settings";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Financeiro" };

export default async function FinanceiroConfigPage() {
  const { session } = await requirePanelRole(["owner"]);
  const flags = await getFinanceFlags(await getDb(), session.tenantId);
  return (
    <SettingsPageShell title="Financeiro" description="Escolha o que o app controla além da agenda. Quem não precisa, não vê nada a mais.">
      <FinanceForm initial={{ payments: flags.paymentsEnabled, commissions: flags.commissionsEnabled, expenses: flags.expensesEnabled }} />
    </SettingsPageShell>
  );
}
