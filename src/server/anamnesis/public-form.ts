import { and, asc, eq, inArray } from "drizzle-orm";
import { anamnesisSettings, anamnesisTemplates, services } from "@/db/schema";
import type { Db } from "@/db/types";
import { safeFields, type AnamnesisField } from "@/lib/anamnesis";
import { mergeTemplates } from "@/lib/anamnesis-merge";
import { withTenant } from "@/server/tenant-db";

export type PublicAnamnesisForm = {
  fields: AnamnesisField[];
  /** Algum serviço escolhido exige a ficha: o botão "Pular" não aparece e o servidor recusa pular. */
  mustFill: boolean;
};

/**
 * Formulário da ficha de saúde para os serviços escolhidos no agendamento público. É montado aqui, a partir
 * dos serviços: o navegador nunca manda a lista de perguntas. Devolve `null` com o módulo desligado ou quando
 * nenhum serviço escolhido tem modelo (com perguntas). Não lê ficha de cliente nenhum.
 */
export async function getPublicAnamnesisForm(
  db: Db,
  tenantId: string,
  serviceIds: string[],
): Promise<PublicAnamnesisForm | null> {
  const ids = [...new Set(serviceIds)];
  if (ids.length === 0) return null;
  return withTenant(db, tenantId, async (tx) => {
    const [settings] = await tx
      .select({ enabled: anamnesisSettings.enabled })
      .from(anamnesisSettings)
      .where(eq(anamnesisSettings.tenantId, tenantId))
      .limit(1);
    if (settings?.enabled !== true) return null;

    const picked = await tx
      .select({ id: services.id, templateId: services.anamnesisTemplateId, required: services.anamnesisRequired })
      .from(services)
      .where(and(eq(services.tenantId, tenantId), inArray(services.id, ids), eq(services.visible, true)));
    // Mantém a ordem pedida pelo cliente.
    const ordered = ids.map((id) => picked.find((s) => s.id === id)).filter((s) => s !== undefined);
    const templateIds = [...new Set(ordered.flatMap((s) => (s.templateId ? [s.templateId] : [])))];
    if (templateIds.length === 0) return null;

    const rows = await tx
      .select({ id: anamnesisTemplates.id, fields: anamnesisTemplates.fields })
      .from(anamnesisTemplates)
      .where(and(eq(anamnesisTemplates.tenantId, tenantId), inArray(anamnesisTemplates.id, templateIds)))
      .orderBy(asc(anamnesisTemplates.createdAt), asc(anamnesisTemplates.id));
    const fieldsByTemplate = new Map(rows.map((r) => [r.id, safeFields(r.fields)]));

    const templates: Array<{ fields: AnamnesisField[] }> = [];
    let mustFill = false;
    for (const service of ordered) {
      const fields = service.templateId ? fieldsByTemplate.get(service.templateId) : undefined;
      if (!fields || fields.length === 0) continue; // modelo sem perguntas não gera formulário
      if (!templates.some((t) => t.fields === fields)) templates.push({ fields });
      if (service.required) mustFill = true;
    }
    const merged = mergeTemplates(templates);
    return merged.length === 0 ? null : { fields: merged, mustFill };
  });
}
