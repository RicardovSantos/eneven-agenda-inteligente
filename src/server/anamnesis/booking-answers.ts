import { anamnesisRecords, bookingAnamnesis } from "@/db/schema";
import type { Db } from "@/db/types";
import { AnamnesisError, validateAnswers, type AnamnesisAnswer } from "@/lib/anamnesis";
import type { PublicAnamnesisForm } from "./public-form";

/** O que o navegador manda sobre a ficha no agendamento. Tudo é conferido de novo aqui. */
export type PublicAnamnesisInput = { skipped: boolean; consent: boolean; answers?: unknown };

export type CheckedAnamnesis = { skipped: true } | { skipped: false; answers: AnamnesisAnswer[] };

const MESSAGES = {
  mustFill: "Preencha a ficha de saúde para agendar este serviço.",
  consent: "Confirme que você autoriza o registro dos seus dados de saúde.",
  foreign: "Há respostas que não pertencem a esta ficha.",
} as const;

/**
 * Confere a ficha enviada contra o formulário calculado no servidor. Pura (sem banco): o agendamento chama antes
 * de criar qualquer coisa, e `saveBookingAnamnesis` chama de novo. Erros de campo vêm em `fieldErrors[id]`.
 */
export function checkBookingAnamnesis(form: PublicAnamnesisForm, input: PublicAnamnesisInput | undefined): CheckedAnamnesis {
  // Sem nada enviado vale como pular, mas só quando nenhum serviço exige a ficha.
  const skipped = input === undefined || input.skipped === true;
  if (skipped) {
    if (form.mustFill) throw new AnamnesisError("validation", MESSAGES.mustFill);
    return { skipped: true };
  }
  const raw = input.answers;
  const record = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const known = new Set(form.fields.map((f) => f.id));
  if (Object.keys(record).some((key) => !known.has(key))) throw new AnamnesisError("validation", MESSAGES.foreign);
  if (input.consent !== true) throw new AnamnesisError("validation", MESSAGES.consent);
  return { skipped: false, answers: validateAnswers(form.fields, record) };
}

/**
 * Grava a ficha do agendamento (chamar dentro da transação do agendamento, com o contexto do tenant).
 * Cliente criado por este agendamento: as respostas entram direto na ficha dele. Cliente que já existia:
 * ficam pendentes no agendamento e a equipe importa; a ficha existente nunca é lida nem alterada aqui.
 */
export async function saveBookingAnamnesis(
  tx: Db,
  params: {
    tenantId: string;
    bookingId: string;
    customerId: string;
    customerCreated: boolean;
    form: PublicAnamnesisForm | null;
    input: PublicAnamnesisInput | undefined;
  },
): Promise<void> {
  const { tenantId, bookingId, customerId, customerCreated, form, input } = params;
  if (!form) return;
  const checked = checkBookingAnamnesis(form, input);
  if (checked.skipped) {
    await tx.insert(bookingAnamnesis).values({ tenantId, bookingId, customerId, answers: [], skipped: true });
    return;
  }
  const now = new Date();
  await tx.insert(bookingAnamnesis).values({
    tenantId,
    bookingId,
    customerId,
    answers: checked.answers,
    skipped: false,
    consentAt: now,
    importedAt: customerCreated ? now : null,
  });
  if (customerCreated) {
    await tx
      .insert(anamnesisRecords)
      .values({ tenantId, customerId, answers: checked.answers, consentAt: now, filledByUserId: null })
      .onConflictDoNothing({ target: [anamnesisRecords.tenantId, anamnesisRecords.customerId] });
  }
}
