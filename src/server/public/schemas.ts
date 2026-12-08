import { z } from "zod";
import { normalizeBrazilPhone } from "@/lib/phone";
import { isValidBirthday } from "@/server/clients/birthday";

/** Mensagens da página pública (pt-BR, dizem o que houve e como resolver). */
export const MESSAGES = {
  consent: "Marque a caixa para concordar com o uso dos seus dados.",
  name: "Informe seu nome (de 2 a 80 caracteres).",
  phone: "Informe um WhatsApp com DDD.",
  email: "Informe um e-mail válido ou deixe em branco.",
  birthday: "Informe um dia e um mês que existam, ou deixe o aniversário em branco.",
  unavailable: "Agendamento online indisponível no momento.",
  generic: "Não foi possível agendar agora. Tente novamente em instantes.",
} as const;

/** "yyyy-MM-dd" de um dia que existe (rejeita 2026-13-45 e 2026-02-30). */
export function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const date = z.string().refine(isRealDate, "Data inválida.");

const selection = {
  serviceIds: z.array(z.uuid()).min(1).max(20),
  professionalId: z.union([z.literal("any"), z.uuid()]),
};

export const slotsInputSchema = z.object({ ...selection, date });
export const datesInputSchema = z.object({ ...selection, from: date });
export type SlotsInput = z.infer<typeof slotsInputSchema>;
export type DatesInput = z.infer<typeof datesInputSchema>;

export const bookInputSchema = z.object({
  ...selection,
  startsAt: z.iso.datetime({ offset: true }),
  name: z.string().trim().min(2, MESSAGES.name).max(80, MESSAGES.name),
  phone: z.string().max(32, MESSAGES.phone).transform((value, ctx) => {
    const normalized = normalizeBrazilPhone(value);
    if (!normalized) {
      ctx.addIssue({ code: "custom", message: MESSAGES.phone });
      return z.NEVER;
    }
    return normalized;
  }),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160, MESSAGES.email)
    .refine((v) => v === "" || z.email().safeParse(v).success, MESSAGES.email)
    .optional(),
  consent: z.literal(true, { error: MESSAGES.consent }),
  /** Aniversário opcional (só dia e mês), para o salão parabenizar. Os dois juntos ou nenhum. */
  birthDay: z.number().int().nullable().optional(),
  birthMonth: z.number().int().nullable().optional(),
  /** Ficha de saúde do agendamento. O servidor decide se há formulário e confere tudo (ver `server/anamnesis`). */
  anamnesis: z.object({ skipped: z.boolean(), consent: z.boolean(), answers: z.unknown().optional() }).optional(),
}).superRefine((value, ctx) => {
  const day = value.birthDay ?? null;
  const month = value.birthMonth ?? null;
  if (day === null && month === null) return;
  if (day === null || month === null || !isValidBirthday(day, month)) {
    ctx.addIssue({ code: "custom", path: ["birthday"], message: MESSAGES.birthday });
  }
});
export type BookInput = z.input<typeof bookInputSchema>;

export const anamnesisFormInputSchema = z.object({ serviceIds: selection.serviceIds });

export const rescheduleInputSchema = z.object({ startsAt: z.iso.datetime({ offset: true }) });

/** Primeira mensagem de cada campo. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in result)) result[key] = issue.message;
  }
  return result;
}
