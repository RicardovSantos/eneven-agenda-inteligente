import type { Db } from "@/db/types";
import { AnamnesisError } from "@/lib/anamnesis";
import { checkBookingAnamnesis, saveBookingAnamnesis } from "@/server/anamnesis/booking-answers";
import { getPublicAnamnesisForm } from "@/server/anamnesis/public-form";
import { BookingError, SLOT_TAKEN_MESSAGE, type BookingErrorCode } from "@/server/agenda/errors";
import { createBooking } from "@/server/agenda/bookings";
import { depositBaseUrl, depositOptionsFor, startDepositCharges } from "@/server/deposit/flow";
import { limitBookingIp, limitBookingPhone } from "@/server/security/limits";
import { rateLimitMessage } from "@/server/security/rate-limit";
import { bookInputSchema, fieldErrorsOf, MESSAGES } from "./schemas";
import { getPublicTenant } from "./tenant";
import { getBookingView, type BookingView } from "./view";

export type BookFailure = {
  ok: false;
  code: "validation" | "rate_limited" | "unavailable" | BookingErrorCode | "error";
  error: string;
  fieldErrors?: Record<string, string>;
};

export type BookResult =
  | {
      ok: true;
      /** Token do link de gestão: vai só para esta resposta e para a URL de `/agendamento/{token}`. */
      token: string;
      booking: BookingView;
    }
  | BookFailure;

/** Erro da ficha vira erro de validação; os campos da ficha vêm como `anamnesis.<id>`. */
function anamnesisFailure(error: AnamnesisError): BookFailure {
  const fieldErrors: Record<string, string> = {};
  for (const [id, message] of Object.entries(error.fieldErrors ?? {})) fieldErrors[`anamnesis.${id}`] = message;
  if (Object.keys(fieldErrors).length === 0) fieldErrors.anamnesis = error.message;
  return { ok: false, code: "validation", error: error.message, fieldErrors };
}

/**
 * Reserva pela página pública. Valida (inclusive o consentimento), aplica o
 * limite (10 / 10 min por IP, 5 / h por telefone), resolve o estabelecimento
 * pelo slug e cria o agendamento com origem `public` (o serviço de reservas
 * revalida expediente, antecedência, conflito e seleção). O token de gestão
 * nunca é registrado em log.
 */
export async function bookPublic(
  db: Db,
  slug: string,
  rawInput: unknown,
  context: { ip: string; now?: Date },
): Promise<BookResult> {
  const parsed = bookInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsOf(parsed.error);
    return {
      ok: false,
      code: "validation",
      error: Object.values(fieldErrors)[0] ?? "Confira os dados informados.",
      fieldErrors,
    };
  }
  const input = parsed.data;

  // O IP conta antes de tudo; o telefone só depois de entrada e estabelecimento
  // válidos, para tentativas inválidas não gastarem a cota de quem tem aquele número.
  const ipLimit = limitBookingIp(context.ip);
  if (!ipLimit.ok) {
    return { ok: false, code: "rate_limited", error: rateLimitMessage(ipLimit.retryAfterSec) };
  }

  const now = context.now ?? new Date();
  const resolved = await getPublicTenant(slug, { db, now });
  if (!resolved || !resolved.canBook) {
    return { ok: false, code: "unavailable", error: MESSAGES.unavailable };
  }
  if (new Date(input.startsAt).getTime() <= now.getTime()) {
    return { ok: false, code: "slot_taken", error: SLOT_TAKEN_MESSAGE };
  }

  // Ficha de saúde: o formulário vem dos serviços (no servidor) e é conferido antes de criar qualquer coisa.
  const form = await getPublicAnamnesisForm(db, resolved.tenant.id, input.serviceIds);
  if (form) {
    try {
      checkBookingAnamnesis(form, input.anamnesis);
    } catch (error) {
      if (error instanceof AnamnesisError) return anamnesisFailure(error);
      throw error;
    }
  }

  const phoneLimit = limitBookingPhone(input.phone);
  if (!phoneLimit.ok) {
    return { ok: false, code: "rate_limited", error: rateLimitMessage(phoneLimit.retryAfterSec) };
  }

  try {
    // Sinal ligado (e conta do Mercado Pago ativa): o horário fica reservado esperando o pagamento.
    const deposit = await depositOptionsFor(db, resolved.tenant.id, now);
    const { bookingId, manageToken, depositId } = await createBooking(
      db,
      resolved.tenant.id,
      {
        serviceIds: input.serviceIds,
        professionalId: input.professionalId,
        startsAt: new Date(input.startsAt),
        customer: {
          name: input.name,
          phone: input.phone,
          email: input.email || null,
          birthDay: input.birthDay ?? null,
          birthMonth: input.birthMonth ?? null,
        },
        source: "public",
        deposit,
        afterCreate: form
          ? (tx, ctx) =>
              saveBookingAnamnesis(tx, {
                tenantId: resolved.tenant.id,
                bookingId: ctx.bookingId,
                customerId: ctx.customerId,
                customerCreated: ctx.customerCreated,
                form,
                input: input.anamnesis,
              })
          : undefined,
      },
      now,
    );
    if (depositId) {
      // Gera o Pix e o link do cartão agora; se falhar, a página de pagamento oferece tentar de novo.
      await startDepositCharges(db, depositId, { backUrl: `${depositBaseUrl()}/agendamento/${manageToken}` }, { now }).catch((error) => {
        console.error("Sinal: falha ao preparar a cobrança", error instanceof Error ? error.name : error);
      });
    }
    const booking = await getBookingView(db, resolved.tenant.id, bookingId, resolved.tenant.timezone);
    return { ok: true, token: manageToken, booking };
  } catch (error) {
    if (error instanceof BookingError) {
      return { ok: false, code: error.code, error: error.message };
    }
    if (error instanceof AnamnesisError) return anamnesisFailure(error);
    console.error("Falha ao criar agendamento público", error instanceof Error ? error.name : error);
    return { ok: false, code: "error", error: MESSAGES.generic };
  }
}
