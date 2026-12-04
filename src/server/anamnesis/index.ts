import { and, eq } from "drizzle-orm";
import { anamnesisRecords, anamnesisSettings } from "@/db/schema";
import type { Db } from "@/db/types";
import {
  AnamnesisError,
  parseFields,
  safeFields,
  validateAnswers,
  type AnamnesisAnswer,
  type AnamnesisField,
} from "@/lib/anamnesis";
import type { PanelActor } from "@/server/agenda/panel-ops";
import { ClientError, getClientProfile } from "@/server/clients";
import { withTenant } from "@/server/tenant-db";

export { AnamnesisError };

export type AnamnesisConfig = { enabled: boolean; fields: AnamnesisField[] };
export type AnamnesisRecordView = {
  answers: AnamnesisAnswer[];
  consentAt: Date;
  updatedAt: Date;
};

export async function getAnamnesisConfig(db: Db, tenantId: string): Promise<AnamnesisConfig> {
  return withTenant(db, tenantId, async (tx) => {
    const [row] = await tx.select().from(anamnesisSettings).where(eq(anamnesisSettings.tenantId, tenantId)).limit(1);
    return { enabled: row?.enabled === true, fields: safeFields(row?.fields ?? []) };
  });
}

/** Só o proprietário. Ligar exige ao menos um campo; desligar mantém o modelo e as fichas. */
export async function saveAnamnesisConfig(
  db: Db,
  actor: PanelActor,
  input: { enabled: boolean; fields: unknown },
): Promise<AnamnesisConfig> {
  if (actor.role !== "owner") throw new AnamnesisError("forbidden", "Só o proprietário configura a ficha de anamnese.");
  const fields = parseFields(input.fields);
  if (input.enabled && fields.length === 0) throw new AnamnesisError("validation", "Inclua ao menos um campo para ligar a ficha.");
  const enabled = input.enabled === true;
  await withTenant(db, actor.tenantId, (tx) =>
    tx
      .insert(anamnesisSettings)
      .values({ tenantId: actor.tenantId, enabled, fields })
      .onConflictDoUpdate({ target: anamnesisSettings.tenantId, set: { enabled, fields, updatedAt: new Date() } }),
  );
  return { enabled, fields };
}

/** Módulo ligado e cliente dentro do escopo de quem pede (o profissional só vê clientes que já atendeu). */
async function access(db: Db, actor: PanelActor, customerId: string): Promise<AnamnesisConfig> {
  const config = await getAnamnesisConfig(db, actor.tenantId);
  if (!config.enabled) throw new AnamnesisError("disabled", "A ficha de anamnese não está ligada.");
  try {
    await getClientProfile(db, actor, customerId, { historyLimit: 1 });
  } catch (error) {
    if (error instanceof ClientError && error.code === "not_found") throw new AnamnesisError("not_found", "Cliente não encontrado.");
    throw error;
  }
  return config;
}

export async function getAnamnesis(
  db: Db,
  actor: PanelActor,
  customerId: string,
): Promise<{ fields: AnamnesisField[]; record: AnamnesisRecordView | null }> {
  const config = await access(db, actor, customerId);
  const record = await withTenant(db, actor.tenantId, async (tx) => {
    const [row] = await tx
      .select({
        answers: anamnesisRecords.answers,
        consentAt: anamnesisRecords.consentAt,
        updatedAt: anamnesisRecords.updatedAt,
      })
      .from(anamnesisRecords)
      .where(and(eq(anamnesisRecords.tenantId, actor.tenantId), eq(anamnesisRecords.customerId, customerId)))
      .limit(1);
    return row ? ({ ...row, answers: row.answers as AnamnesisAnswer[] } satisfies AnamnesisRecordView) : null;
  });
  return { fields: config.fields, record };
}

/** Cria ou atualiza a ficha. A primeira vez exige a confirmação de consentimento; depois ela é mantida. */
export async function saveAnamnesis(
  db: Db,
  actor: PanelActor,
  customerId: string,
  input: { answers: unknown; consent: boolean },
): Promise<void> {
  const config = await access(db, actor, customerId);
  const answers = validateAnswers(config.fields, input.answers);
  await withTenant(db, actor.tenantId, async (tx) => {
    const [existing] = await tx
      .select({ id: anamnesisRecords.id })
      .from(anamnesisRecords)
      .where(and(eq(anamnesisRecords.tenantId, actor.tenantId), eq(anamnesisRecords.customerId, customerId)))
      .limit(1);
    if (existing) {
      await tx
        .update(anamnesisRecords)
        .set({ answers, filledByUserId: actor.userId, updatedAt: new Date() })
        .where(and(eq(anamnesisRecords.tenantId, actor.tenantId), eq(anamnesisRecords.id, existing.id)));
      return;
    }
    if (input.consent !== true) throw new AnamnesisError("validation", "Confirme que o cliente autorizou o registro dos dados.");
    await tx.insert(anamnesisRecords).values({
      tenantId: actor.tenantId,
      customerId,
      answers,
      consentAt: new Date(),
      filledByUserId: actor.userId,
    });
  });
}

/** Só o proprietário apaga a ficha de um cliente. */
export async function deleteAnamnesis(db: Db, actor: PanelActor, customerId: string): Promise<void> {
  if (actor.role !== "owner") throw new AnamnesisError("forbidden", "Só o proprietário apaga a ficha.");
  await access(db, actor, customerId);
  await withTenant(db, actor.tenantId, (tx) =>
    tx.delete(anamnesisRecords).where(and(eq(anamnesisRecords.tenantId, actor.tenantId), eq(anamnesisRecords.customerId, customerId))),
  );
}
