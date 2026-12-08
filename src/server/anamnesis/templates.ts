import { and, asc, eq } from "drizzle-orm";
import { anamnesisTemplates, services } from "@/db/schema";
import type { Db } from "@/db/types";
import { AnamnesisError, parseFields, safeFields, type AnamnesisField } from "@/lib/anamnesis";
import type { PanelActor } from "@/server/agenda/panel-ops";
import { isUniqueViolation } from "@/server/db-errors";
import { withTenant } from "@/server/tenant-db";

export const MAX_TEMPLATES = 10;
export const TEMPLATE_NAME_MAX = 60;
/** Nome do modelo criado a partir da ficha que o salão já tinha antes dos modelos com nome. */
export const DEFAULT_TEMPLATE_NAME = "Ficha padrão";

export type TemplateView = {
  id: string;
  name: string;
  fields: AnamnesisField[];
  /** Serviços que usam este modelo (inclui arquivados, que também impedem a exclusão). */
  usedBy: Array<{ id: string; name: string }>;
};

/** Modelos do salão, do mais antigo ao mais novo. */
export async function listTemplates(db: Db, tenantId: string): Promise<TemplateView[]> {
  return withTenant(db, tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(anamnesisTemplates)
      .where(eq(anamnesisTemplates.tenantId, tenantId))
      .orderBy(asc(anamnesisTemplates.createdAt), asc(anamnesisTemplates.id));
    const used = await tx
      .select({ id: services.id, name: services.name, archivedAt: services.archivedAt, templateId: services.anamnesisTemplateId })
      .from(services)
      .where(eq(services.tenantId, tenantId));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      fields: safeFields(row.fields),
      usedBy: used
        .filter((s) => s.templateId === row.id)
        .map((s) => ({ id: s.id, name: s.archivedAt ? `${s.name} (arquivado)` : s.name })),
    }));
  });
}

function cleanName(input: unknown): string {
  const name = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : "";
  if (name === "" || name.length > TEMPLATE_NAME_MAX) {
    throw new AnamnesisError("validation", `Dê um nome ao modelo (até ${TEMPLATE_NAME_MAX} caracteres).`);
  }
  return name;
}

/** Só o proprietário. Sem `id` cria (até 10 modelos); com `id` edita. Nome único no salão, sem diferenciar maiúsculas. */
export async function saveTemplate(
  db: Db,
  actor: PanelActor,
  input: { id?: string; name: unknown; fields: unknown },
): Promise<{ id: string }> {
  if (actor.role !== "owner") throw new AnamnesisError("forbidden", "Só o proprietário edita os modelos de ficha.");
  const name = cleanName(input.name);
  const fields = parseFields(input.fields);
  if (fields.length === 0) throw new AnamnesisError("validation", "Inclua ao menos uma pergunta no modelo.");
  try {
    return await withTenant(db, actor.tenantId, async (tx) => {
      if (input.id) {
        const [row] = await tx
          .update(anamnesisTemplates)
          .set({ name, fields, updatedAt: new Date() })
          .where(and(eq(anamnesisTemplates.tenantId, actor.tenantId), eq(anamnesisTemplates.id, input.id)))
          .returning({ id: anamnesisTemplates.id });
        if (!row) throw new AnamnesisError("not_found", "Modelo não encontrado.");
        return row;
      }
      const existing = await tx.select({ id: anamnesisTemplates.id }).from(anamnesisTemplates).where(eq(anamnesisTemplates.tenantId, actor.tenantId));
      if (existing.length >= MAX_TEMPLATES) {
        throw new AnamnesisError("validation", `Cada salão pode ter até ${MAX_TEMPLATES} modelos de ficha.`);
      }
      const [row] = await tx
        .insert(anamnesisTemplates)
        .values({ tenantId: actor.tenantId, name, fields })
        .returning({ id: anamnesisTemplates.id });
      return row;
    });
  } catch (error) {
    if (isUniqueViolation(error, "anamnesis_templates_tenant_name_idx")) {
      throw new AnamnesisError("validation", "Já existe um modelo com esse nome.");
    }
    throw error;
  }
}

/** Só o proprietário. Modelo em uso por algum serviço não pode ser excluído. */
export async function deleteTemplate(db: Db, actor: PanelActor, id: string): Promise<void> {
  if (actor.role !== "owner") throw new AnamnesisError("forbidden", "Só o proprietário exclui modelos de ficha.");
  const templates = await listTemplates(db, actor.tenantId);
  const template = templates.find((t) => t.id === id);
  if (!template) throw new AnamnesisError("not_found", "Modelo não encontrado.");
  if (template.usedBy.length > 0) {
    throw new AnamnesisError(
      "validation",
      `Este modelo está em uso por: ${template.usedBy.map((s) => s.name).join(", ")}. Troque o modelo desses serviços antes de excluir.`,
    );
  }
  await withTenant(db, actor.tenantId, (tx) =>
    tx.delete(anamnesisTemplates).where(and(eq(anamnesisTemplates.tenantId, actor.tenantId), eq(anamnesisTemplates.id, id))),
  );
}
