"use client";

import { useEffect, useState, useTransition } from "react";
import {
  getBookingAnamnesisAction,
  importBookingAnamnesisAction,
  type BookingAnamnesisResult,
} from "@/app/painel/clientes/anamnese-actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { AnamnesisAnswer } from "@/lib/anamnesis";

const answerText = (a: AnamnesisAnswer) =>
  a.type === "yesno" ? (a.value === "yes" ? `Sim${a.detail ? ` — ${a.detail}` : ""}` : "Não") : Array.isArray(a.value) ? a.value.join(", ") : a.value;

const LABELS = {
  filled: "Ficha de saúde: preenchida pelo cliente",
  skipped: "Ficha de saúde: o cliente pulou (preencher no local)",
  pending_import: "Ficha de saúde: respostas novas aguardando importação",
} as const;

/**
 * Situação da ficha de saúde enviada neste agendamento. Só aparece com o módulo ligado e quando o cliente
 * enviou algo; não mostra nada no modo suporte (a ação recusa).
 */
export function BookingAnamnesisNote({ bookingId, readOnly }: { bookingId: string; readOnly: boolean }) {
  const toast = useToast();
  const [state, setState] = useState<BookingAnamnesisResult | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    getBookingAnamnesisAction(bookingId)
      .then((result) => alive && setState(result))
      .catch(() => alive && setState({ ok: false }));
    return () => {
      alive = false;
    };
  }, [bookingId]);

  if (!state || !state.ok || state.status === "none") return null;

  function importNow() {
    start(async () => {
      const result = await importBookingAnamnesisAction(bookingId).catch(() => null);
      if (!result?.ok) return toast.show(result?.error ?? "Não foi possível concluir agora. Tente novamente em instantes.");
      toast.show(result.message);
      setState(await getBookingAnamnesisAction(bookingId).catch(() => ({ ok: false }) as const));
    });
  }

  return (
    <section aria-label="Ficha de saúde do agendamento" className="flex flex-col gap-2 rounded-2xl bg-canvas p-4 text-sm">
      <h3 className="m-0 font-semibold">{LABELS[state.status]}</h3>
      {state.status === "pending_import" ? (
        <>
          <p className="m-0 text-ink-muted">
            Este telefone já tinha uma ficha. Nada foi alterado nela. Confira as respostas e importe se forem as do cliente.
          </p>
          <dl className="m-0 flex flex-col">
            {state.answers.map((a) => (
              <div key={a.id} className="flex flex-col gap-0.5 border-t border-line/60 py-1.5">
                <dt className="text-[0.8125rem] text-ink-muted">{a.label}</dt>
                <dd className="m-0 whitespace-pre-wrap break-words">{answerText(a)}</dd>
              </div>
            ))}
          </dl>
          <Button type="button" onClick={importNow} disabled={pending || readOnly} className="self-start">
            Importar para a ficha
          </Button>
        </>
      ) : null}
    </section>
  );
}
