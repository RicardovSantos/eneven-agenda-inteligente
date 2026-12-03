"use client";

import { useActionState, useState } from "react";
import { saveFinanceSettingsAction, type FinanceFormState } from "@/app/painel/configuracoes/financeiro/actions";
import { Switch } from "@/components/ui/switch";
import { useToastOnResult } from "@/components/ui/toast";
import { FormFooter, useSettingsForm } from "./settings-save";
import { SettingsSection } from "./settings-section";

export function FinanceForm({ initial }: { initial: { payments: boolean; commissions: boolean; expenses: boolean } }) {
  const [state, formAction, pending] = useActionState<FinanceFormState, FormData>(saveFinanceSettingsAction, {});
  useToastOnResult(state);
  const { setFormElement, onSubmit } = useSettingsForm({ pending, action: formAction });
  const [commissions, setCommissions] = useState(initial.commissions);
  const [payments, setPayments] = useState(initial.payments);
  const [expenses, setExpenses] = useState(initial.expenses);
  // Comissão se calcula sobre o valor cobrado, então ligar comissões liga o pedido de valor.
  const paymentsOn = payments || commissions;

  return (
    <SettingsSection
      id="finance"
      title="Módulos financeiros"
      description="Tudo começa desligado e a agenda continua simples: marcar “Atendido” é um toque. Ligue só o que você usa."
    >
      <form ref={setFormElement} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <input type="hidden" name="payments" value={paymentsOn ? "true" : "false"} />
        <input type="hidden" name="commissions" value={commissions ? "true" : "false"} />
        <input type="hidden" name="expenses" value={expenses ? "true" : "false"} />

        <div className="flex items-start gap-3">
          <Switch checked={paymentsOn} onCheckedChange={setPayments} disabled={commissions} label="Registrar valor cobrado e forma de pagamento" />
          <div className="flex min-w-0 flex-col">
            <span className="font-semibold">Valor cobrado e forma de pagamento</span>
            <span className="text-[0.8125rem] leading-snug text-ink-muted">
              Ao marcar “Atendido”, o app pergunta quanto foi cobrado (já preenchido com o valor do serviço) e como foi pago. Os números do Painel passam a usar o valor cobrado.
              {commissions ? " Ligado porque as comissões dependem dele." : ""}
            </span>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <Switch checked={commissions} onCheckedChange={setCommissions} label="Calcular comissão da equipe" />
          <div className="flex min-w-0 flex-col">
            <span className="font-semibold">Comissão da equipe</span>
            <span className="text-[0.8125rem] leading-snug text-ink-muted">
              Defina a porcentagem de cada profissional (e exceções por serviço) em Financeiro → Comissões (aba “Comissões”). A comissão de cada atendimento é calculada quando você marca “Atendido”; mudar a porcentagem depois vale só para os próximos. O fechamento do mês e os vales ficam na mesma tela.
            </span>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <Switch checked={expenses} onCheckedChange={setExpenses} label="Controlar despesas e ver o resumo financeiro" />
          <div className="flex min-w-0 flex-col">
            <span className="font-semibold">Despesas e resumo do mês</span>
            <span className="text-[0.8125rem] leading-snug text-ink-muted">
              Lance o que você paga (aluguel, contas, materiais...) e veja o resultado do mês: o que entrou, menos comissões e despesas. O resumo só conta o que foi lançado.
            </span>
          </div>
        </div>
        <FormFooter error={state.error} />
      </form>
    </SettingsSection>
  );
}
