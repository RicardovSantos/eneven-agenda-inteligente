"use client";

import { Loader2 } from "lucide-react";
import { AnamnesisFields, type Draft } from "@/components/anamnesis/anamnesis-fields";
import type { PublicAnamnesisForm } from "@/server/anamnesis/public-form";

export const ANAMNESIS_CONSENT_MESSAGE = "Marque a caixa para autorizar o registro dos seus dados de saúde.";

/** Prefixo das chaves de erro que o servidor devolve para as perguntas (`anamnesis.<id>`). */
export const ANAMNESIS_ERROR_PREFIX = "anamnesis.";

/**
 * Ficha de saúde no passo "Seus dados". Controlada pelo fluxo de agendamento (o envio precisa dos valores).
 * `form` é `undefined` enquanto carrega e `null` quando os serviços escolhidos não têm ficha. Nada aqui lê
 * ficha de cliente existente: a página pública nunca mostra dado de saúde de ninguém.
 */
export function AnamnesisStep({
  form,
  draft,
  onDraftChange,
  consent,
  onConsentChange,
  skipped,
  onSkippedChange,
  errors,
}: {
  form: PublicAnamnesisForm | null | undefined;
  draft: Draft;
  onDraftChange: (id: string, value: unknown) => void;
  consent: boolean;
  onConsentChange: (value: boolean) => void;
  skipped: boolean;
  onSkippedChange: (value: boolean) => void;
  errors: Record<string, string>;
}) {
  if (form === undefined) {
    return (
      <p role="status" className="m-0 flex items-center gap-2 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Carregando a ficha de saúde…
      </p>
    );
  }
  if (form === null) return null;

  const generalError = errors.anamnesis;
  const consentError = errors[`${ANAMNESIS_ERROR_PREFIX}consent`];

  return (
    <section aria-labelledby="titulo-ficha-saude" className="flex flex-col gap-4 rounded-panel border border-line p-4" data-anamnesis-step>
      <div className="flex flex-col gap-1">
        <h3 id="titulo-ficha-saude" className="m-0 font-display text-[17px] font-semibold">Ficha de saúde</h3>
        <p className="m-0 text-sm leading-snug text-ink-muted">
          {form.mustFill
            ? "Este serviço pede que você responda antes de agendar. Os dados ficam só com o estabelecimento, para o seu atendimento."
            : "Se preferir, você pode pular e preencher no local. Os dados ficam só com o estabelecimento, para o seu atendimento."}
        </p>
      </div>

      {/* Mensagens da ficha são anunciadas por leitores de tela quando aparecem. */}
      <div aria-live="polite" className="flex flex-col gap-1">
        {generalError ? <p role="alert" className="m-0 text-sm text-danger">{generalError}</p> : null}
      </div>

      {skipped ? (
        <div className="flex flex-col items-start gap-2">
          <p className="m-0 text-sm">Você pulou a ficha de saúde. O estabelecimento pede para preencher no local.</p>
          <button
            type="button"
            onClick={() => onSkippedChange(false)}
            className="flex min-h-11 items-center font-semibold text-foreground underline underline-offset-4"
          >
            Preencher agora
          </button>
        </div>
      ) : (
        <>
          <AnamnesisFields
            fields={form.fields}
            draft={draft}
            errors={errors}
            idPrefix="ficha"
            errorPrefix={ANAMNESIS_ERROR_PREFIX}
            onChange={onDraftChange}
          />
          <div className="flex flex-col gap-1.5">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm leading-snug">
              <input
                type="checkbox"
                name="anamnesis-consent"
                checked={consent}
                onChange={(e) => onConsentChange(e.target.checked)}
                aria-invalid={consentError ? true : undefined}
                aria-describedby={consentError ? "anamnesis-consent-error" : undefined}
                className="m-0 mt-0.5 size-[22px] shrink-0 accent-(--brand)"
              />
              <span>Autorizo o registro destas informações de saúde para o meu atendimento.</span>
            </label>
            {consentError ? <p id="anamnesis-consent-error" className="m-0 text-sm text-danger">{consentError}</p> : null}
          </div>
          {!form.mustFill ? (
            <button
              type="button"
              onClick={() => onSkippedChange(true)}
              className="flex min-h-11 items-center self-start font-semibold text-foreground underline underline-offset-4"
            >
              Pular
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
