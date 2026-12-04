import type { Metadata } from "next";
import { AnamnesisForm } from "@/components/settings/anamnesis-form";
import { SettingsPageShell } from "@/components/settings/settings-nav";
import { getDb } from "@/db/client";
import { STARTER_FIELDS } from "@/lib/anamnesis";
import { getAnamnesisConfig } from "@/server/anamnesis";
import { requirePanelRole } from "@/server/panel/roles";

export const metadata: Metadata = { title: "Ficha de anamnese" };

export default async function AnamnesePage() {
  const { session } = await requirePanelRole(["owner"]);
  const config = await getAnamnesisConfig(await getDb(), session.tenantId);
  return (
    <SettingsPageShell
      title="Ficha de anamnese"
      description="Registre no cadastro do cliente as informações de saúde que você precisa antes de atender. Quem não usa, não vê nada a mais."
    >
      <AnamnesisForm initial={{ enabled: config.enabled, fields: config.fields.length > 0 ? config.fields : STARTER_FIELDS }} />
    </SettingsPageShell>
  );
}
