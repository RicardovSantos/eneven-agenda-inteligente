import type { Metadata } from "next";
import { AnamnesisTemplates } from "@/components/settings/anamnesis-templates";
import { SettingsPageShell } from "@/components/settings/settings-nav";
import { getDb } from "@/db/client";
import { getAnamnesisConfig } from "@/server/anamnesis";
import { listTemplates } from "@/server/anamnesis/templates";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Ficha de anamnese" };

export default async function AnamnesePage() {
  const { session } = await requirePanelRole(["owner"]);
  const db = await getDb();
  const [config, templates] = await Promise.all([getAnamnesisConfig(db, session.tenantId), listTemplates(db, session.tenantId)]);
  return (
    <SettingsPageShell
      title="Ficha de anamnese"
      description="Crie modelos de ficha e escolha, em cada serviço, qual o cliente preenche ao agendar. Quem não usa, não vê nada a mais."
    >
      <AnamnesisTemplates enabled={config.enabled} templates={templates} />
    </SettingsPageShell>
  );
}
