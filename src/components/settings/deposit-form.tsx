"use client";

import { useActionState, useState } from "react";
import { saveDepositRuleAction, type DepositFormState } from "@/app/painel/configuracoes/sinal/actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToastOnResult } from "@/components/ui/toast";
import { FormFooter, useSettingsForm } from "./settings-save";
import { SettingsSection } from "./settings-section";

export type DepositFormInitial = {
  enabled: boolean;
  amountType: "fixed" | "percent";
  /** Em reais, já formatado para o campo ("30,00"). */
  fixed: string;
  percent: string;
};

const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Mesmo cálculo do servidor (`depositCentsFor`), só para o exemplo na tela. */
function exampleText(amountType: "fixed" | "percent", fixed: string, percent: string): string | null {
  const total = 10_000;
  if (amountType === "percent") {
    const p = Number(percent);
    if (!Number.isInteger(p) || p < 1 || p > 100) return null;
    return `Num atendimento de ${brl(total)}, o cliente paga ${brl(Math.ceil((total * p) / 100))} de sinal para confirmar o horário.`;
  }
  const cleaned = fixed.replace(/r\$/i, "").replace(/\s/g, "");
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(/[.,]/);
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return `Cada agendamento pede ${brl(cents)} de sinal (nunca mais que o valor do atendimento).`;
}

export function DepositForm({ initial, canEnable }: { initial: DepositFormInitial; canEnable: boolean }) {
  const [state, formAction, pending] = useActionState<DepositFormState, FormData>(saveDepositRuleAction, {});
  useToastOnResult(state);
  const { setFormElement, onSubmit } = useSettingsForm({ pending, action: formAction });
  const [enabled, setEnabled] = useState(initial.enabled);
  const [amountType, setAmountType] = useState(initial.amountType);
  const [fixed, setFixed] = useState(initial.fixed);
  const [percent, setPercent] = useState(initial.percent);
  const errors = state.fieldErrors ?? {};
  const example = exampleText(amountType, fixed, percent);

  return (
    <SettingsSection
      id="deposit-rule"
      title="Exigir sinal"
      description="Quem agenda pelo seu link paga o sinal por Pix ou cartão. O horário fica reservado por 30 minutos e só é confirmado depois do pagamento."
    >
      <form ref={setFormElement} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <input type="hidden" name="enabled" value={enabled ? "true" : "false"} />
        <div className="flex items-center gap-3">
          <Switch checked={enabled} onCheckedChange={setEnabled} label="Exigir sinal nos agendamentos pelo link" disabled={!canEnable && !enabled} />
          <div className="flex min-w-0 flex-col">
            <span className="font-semibold">{enabled ? "Sinal ligado" : "Sinal desligado"}</span>
            <span className={`text-[0.8125rem] leading-snug ${errors.enabled ? "text-danger" : "text-ink-muted"}`}>
              {errors.enabled ?? (canEnable ? "Agendamentos feitos por você no painel não pedem sinal." : "Conecte a conta do Mercado Pago acima para ligar.")}
            </span>
          </div>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Valor do sinal</legend>
          {([
            { value: "percent", label: "Percentual do atendimento", hint: "Acompanha o preço dos serviços escolhidos." },
            { value: "fixed", label: "Valor fixo", hint: "O mesmo valor para qualquer agendamento." },
          ] as const).map((item) => (
            <label key={item.value} className="flex min-h-14 cursor-pointer items-start gap-3 rounded-field border border-line bg-surface px-3.5 py-3 has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
              <input type="radio" name="amountType" value={item.value} checked={amountType === item.value} onChange={() => setAmountType(item.value)} className="mt-0.5 size-5 shrink-0 accent-(--primary)" />
              <span className="flex flex-col text-[0.9375rem] leading-snug">
                <span className="font-semibold">{item.label}</span>
                <span className="text-ink-muted">{item.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {amountType === "percent" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="percent">Percentual (%)</Label>
            <Input id="percent" name="percent" inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)} aria-invalid={errors.percent ? true : undefined} aria-describedby="percent-hint" className="max-w-40" />
            <p id="percent-hint" className={`text-[0.8125rem] leading-snug ${errors.percent ? "text-danger" : "text-ink-muted"}`}>{errors.percent ?? "Entre 1% e 100%."}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="fixed">Valor (R$)</Label>
            <Input id="fixed" name="fixed" inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value)} aria-invalid={errors.fixed ? true : undefined} aria-describedby="fixed-hint" className="max-w-40" />
            <p id="fixed-hint" className={`text-[0.8125rem] leading-snug ${errors.fixed ? "text-danger" : "text-ink-muted"}`}>{errors.fixed ?? "Entre R$ 1,00 e R$ 10.000,00."}</p>
          </div>
        )}
        {/* O campo que não está na tela continua indo no envio, para não perder o valor guardado. */}
        {amountType === "percent" ? <input type="hidden" name="fixed" value={fixed} /> : <input type="hidden" name="percent" value={percent} />}

        {example ? <p className="m-0 rounded-field bg-primary-soft px-4 py-3 text-sm">{example}</p> : null}
        <FormFooter error={state.error} />
      </form>
    </SettingsSection>
  );
}
