import { and, asc, eq } from "drizzle-orm";
import { anamnesisRecords, anamnesisSettings, anamnesisTemplates, bookingAnamnesis, bookings } from "@/db/schema";
import type { Db } from "@/db/types";
import {
  AnamnesisError,
  parseFields,
  safeFields,
  validateAnswers,
  type AnamnesisAnswer,
  type AnamnesisField,
} from "@/lib/anamnesis";
import { mergeAnswersIntoRecord, mergeTemplates } from "@/lib/anamnesis-merge";
import type { PanelActor } from "@/server/agenda/panel-ops";
import { ClientError, getClientProfile } from "@/server/clients";
import { withTenant } from "@/server/tenant-db";
import { DEFAULT_TEMPLATE_NAME, listTemplates } from "./templates";

export { AnamnesisError };

export type AnamnesisConfig = { enabled: boolean; fields: AnamnesisField[] };
export type AnamnesisRecordView = {
  answers: AnamnesisAnswer[];
  consentAt: Date;
  updatedAt: Date;
};

/** Interruptor do salão e as perguntas de todos os modelos juntas (sem repetir a mesma pergunta). */
export async function getAnamnesisConfig(db: Db, tenantId: string): Promise<AnamnesisConfig> {
  const [enabled, templates] = await Promise.all([
    withTenant(db, tenantId, async (tx) => {
      const [row] = await tx.select().from(anamnesisSettings).where(eq(anamnesisSettings.tenantId, tenantId)).limit(1);
      return { enabled: row?.enabled === true, legacy: safeFields(row?.fields ?? []) };
    }),
    listTemplates(db, tenantId),
  ]);
  const fields = templates.length > 0 ? mergeTemplates(templates) : enabled.legacy;
  return { enabled: enabled.enabled, fields };
}

/**
 * Compatibilidade com a ficha única: grava o interruptor e as perguntas no modelo mais antigo
 * ("Ficha padrão", criado se não existir). A tela nova usa `saveTemplate` e `setAnamnesisEnabled`.
 * Só o proprietário. Ligar exige ao menos um campo; desligar mantém o modelo e as fichas.
 */
export async function saveAnamnesisConfig(
  db: Db,
  actor: PanelActor,
  input: { enabled: boolean; fields: unknown },
): Promise<AnamnesisConfig> {
  if (actor.role !== "owner") throw new AnamnesisError("forbidden", "Só o proprietário configura a ficha de anamnese.");
  const fields = parseFields(input.fields);
  if (input.enabled && fields.length === 0) throw new AnamnesisError("validation", "Inclua ao menos um campo para ligar a ficha.");
  const enabled = input.enabled === true;
  await withTenant(db, actor.tenantId, async (tx) => {
    await tx
      .insert(anamnesisSettings)
      .values({ tenantId: actor.tenantId, enabled, fields })
      .onConflictDoUpdate({ target: anamnesisSettings.tenantId, set: { enabled, fields, updatedAt: new Date() } });
    const [oldest] = await tx
      .select({ id: anamnesisTemplates.id })
      .from(anamnesisTemplates)
      .where(eq(anamnesisTemplates.tenantId, actor.tenantId))
      .orderBy(asc(anamnesisTemplates.createdAt), asc(anamnesisTemplates.id))
      .limit(1);
    if (oldest) {
      await tx.update(anamnesisTemplates).set({ fields, updatedAt: new Date() }).where(eq(anamnesisTemplates.id, oldest.id));
    } else if (fields.length > 0) {
      await tx.insert(anamnesisTemplates).values({ tenantId: actor.tenantId, name: DEFAULT_TEMPLATE_NAME, fields });
    }
  });
  return getAnamnesisConfig(db, actor.tenantId);
}

/** Só o proprietário. Ligar exige ao menos um modelo; desligar mantém modelos, vínculos e fichas. */
export async function setAnamnesisEnabled(db: Db, actor: PanelActor, enabled: boolean): Promise<void> {
  if (actor.role !== "owner") throw new AnamnesisError("forbidden", "Só o proprietário configura a ficha de anamnese.");
  if (enabled && (await listTemplates(db, actor.tenantId)).length === 0) {
    throw new AnamnesisError("validation", "Crie ao menos um modelo de ficha para ligar.");
  }
  await withTenant(db, actor.tenantId, (tx) =>
    tx
      .insert(anamnesisSettings)
      .values({ tenantId: actor.tenantId, enabled })
      .onConflictDoUpdate({ target: anamnesisSettings.tenantId, set: { enabled, updatedAt: new Date() } }),
  );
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
  input: { answers: unknown; consent: boolean; templateId?: string },
): Promise<void> {
  const config = await access(db, actor, customerId);
  // Com um modelo escolhido, valida só as perguntas dele e junta o resto à ficha que já existe.
  let fields = config.fields;
  if (input.templateId) {
    const template = (await listTemplates(db, actor.tenantId)).find((t) => t.id === input.templateId);
    if (!template) throw new AnamnesisError("not_found", "Modelo não encontrado.");
    fields = template.fields;
  }
  let answers = validateAnswers(fields, input.answers);
  await withTenant(db, actor.tenantId, async (tx) => {
    const [existing] = await tx
      .select({ id: anamnesisRecords.id, answers: anamnesisRecords.answers })
      .from(anamnesisRecords)
      .where(and(eq(anamnesisRecords.tenantId, actor.tenantId), eq(anamnesisRecords.customerId, customerId)))
      .limit(1);
    if (existing && input.templateId) answers = mergeAnswersIntoRecord(existing.answers as AnamnesisAnswer[], answers);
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

export type BookingAnamnesisView = {
  /** `filled`: preenchida (já na ficha do cliente); `pending_import`: aguarda a equipe importar; `none`: nada enviado. */
  status: "filled" | "skipped" | "pending_import" | "none";
  customerId: string;
  answers: AnamnesisAnswer[];
};

/** Cliente do agendamento (ou "não encontrado"), antes de checar módulo e escopo. */
async function bookingCustomerId(db: Db, tenantId: string, bookingId: string): Promise<string> {
  const row = await withTenant(db, tenantId, async (tx) => {
    const [found] = await tx
      .select({ customerId: bookings.customerId })
      .from(bookings)
      .where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, bookingId)))
      .limit(1);
    return found;
  });
  if (!row) throw new AnamnesisError("not_found", "Agendamento não encontrado.");
  return row.customerId;
}

/**
 * Ficha que o cliente enviou ao agendar. Mesmas regras de acesso da ficha do cliente: módulo ligado e, para o
 * profissional, só clientes que ele já atendeu.
 */
export async function getBookingAnamnesis(db: Db, actor: PanelActor, bookingId: string): Promise<BookingAnamnesisView> {
  const customerId = await bookingCustomerId(db, actor.tenantId, bookingId);
  await access(db, actor, customerId);
  const row = await withTenant(db, actor.tenantId, async (tx) => {
    const [found] = await tx
      .select({ answers: bookingAnamnesis.answers, skipped: bookingAnamnesis.skipped, importedAt: bookingAnamnesis.importedAt })
      .from(bookingAnamnesis)
      .where(and(eq(bookingAnamnesis.tenantId, actor.tenantId), eq(bookingAnamnesis.bookingId, bookingId)))
      .limit(1);
    return found;
  });
  if (!row) return { status: "none", customerId, answers: [] };
  if (row.skipped) return { status: "skipped", customerId, answers: [] };
  return {
    status: row.importedAt ? "filled" : "pending_import",
    customerId,
    answers: row.answers as AnamnesisAnswer[],
  };
}

/**
 * Passa as respostas pendentes para a ficha do cliente: a resposta nova substitui a da mesma pergunta e as demais
 * ficam. Importar de novo não repete nada.
 */
export async function importBookingAnamnesis(db: Db, actor: PanelActor, bookingId: string): Promise<void> {
  const customerId = await bookingCustomerId(db, actor.tenantId, bookingId);
  await access(db, actor, customerId);
  await withTenant(db, actor.tenantId, async (tx) => {
    const [row] = await tx
      .select()
      .from(bookingAnamnesis)
      .where(and(eq(bookingAnamnesis.tenantId, actor.tenantId), eq(bookingAnamnesis.bookingId, bookingId)))
      .limit(1)
      .for("update");
    if (!row || row.skipped) throw new AnamnesisError("not_found", "Não há ficha enviada neste agendamento.");
    if (row.importedAt) return;
    const incoming = row.answers as AnamnesisAnswer[];
    const now = new Date();
    const [existing] = await tx
      .select({ id: anamnesisRecords.id, answers: anamnesisRecords.answers })
      .from(anamnesisRecords)
      .where(and(eq(anamnesisRecords.tenantId, actor.tenantId), eq(anamnesisRecords.customerId, customerId)))
      .limit(1);
    if (existing) {
      await tx
        .update(anamnesisRecords)
        .set({ answers: mergeAnswersIntoRecord(existing.answers as AnamnesisAnswer[], incoming), filledByUserId: actor.userId, updatedAt: now })
        .where(and(eq(anamnesisRecords.tenantId, actor.tenantId), eq(anamnesisRecords.id, existing.id)));
    } else {
      await tx.insert(anamnesisRecords).values({
        tenantId: actor.tenantId,
        customerId,
        answers: incoming,
        consentAt: row.consentAt ?? now,
        filledByUserId: actor.userId,
      });
    }
    await tx
      .update(bookingAnamnesis)
      .set({ importedAt: now, importedByUserId: actor.userId })
      .where(and(eq(bookingAnamnesis.tenantId, actor.tenantId), eq(bookingAnamnesis.id, row.id)));
  });
}
