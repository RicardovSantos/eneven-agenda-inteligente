import { Wallet } from "lucide-react";
import type { Metadata } from "next";
import { DepositForm } from "@/components/settings/deposit-form";
import { SettingsPageShell } from "@/components/settings/settings-nav";
import { getDb } from "@/db/client";
import { getDepositAccount } from "@/server/deposit/accounts";
import { depositFeatureEnabled } from "@/server/deposit/config";
import { getDepositRule } from "@/server/deposit/settings";
import { requirePanelRole } from "@/server/panel/roles";
import { disconnectDepositAction } from "./actions";

export const metadata: Metadata = { title: "Sinal do agendamento" };

const MESSAGES: Record<string, { tone: "ok" | "warn"; text: string }> = {
  conectado: { tone: "ok", text: "Conta do Mercado Pago conectada. Agora escolha o valor do sinal e ligue quando quiser." },
  cancelado: { tone: "warn", text: "Conexão cancelada. Nada foi alterado." },
  sem_acesso: { tone: "warn", text: "Só o proprietário pode conectar a conta que recebe o sinal (e não no modo suporte)." },
  erro: { tone: "warn", text: "Não foi possível conectar agora. Tente novamente em instantes." },
};

const button = "flex min-h-11 w-full items-center justify-center rounded-field px-4 text-center font-semibold sm:w-auto";
const primary = `${button} bg-primary text-primary-foreground`;
const disabledButton = `${button} cursor-not-allowed border border-line bg-canvas text-ink-muted opacity-70`;

export default async function SinalPage({ searchParams }: PageProps<"/painel/configuracoes/sinal">) {
  const { session } = await requirePanelRole(["owner"]);
  const { mp } = await searchParams;
  const flag = typeof mp === "string" ? MESSAGES[mp] : undefined;
  const enabled = depositFeatureEnabled();
  const db = await getDb();
  const account = await getDepositAccount(db, session.tenantId);
  const rule = await getDepositRule(db, session.tenantId);
  const active = account?.status === "active";

  return (
    <SettingsPageShell title="Sinal do agendamento" description="Peça um sinal por Pix ou cartão para confirmar os agendamentos feitos pelo seu link. O dinheiro cai direto na sua conta do Mercado Pago.">
      {flag ? <p role="status" className={`m-0 rounded-field border-l-[3px] px-4 py-3 text-sm ${flag.tone === "ok" ? "border-success bg-success/10" : "border-danger bg-danger-soft"}`}>{flag.text}</p> : null}

      <section aria-labelledby="mp-title" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 sm:p-6">
        <header className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary" aria-hidden="true"><Wallet className="size-6" /></span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="mp-title" className="text-xl font-semibold">Conta que recebe</h2>
              {!enabled ? <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary">Em breve</span> : account ? <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${active ? "bg-success/15 text-success" : "bg-danger-soft text-danger"}`}>{active ? "Conectada" : "Precisa reconectar"}</span> : null}
            </div>
            <p className="m-0 text-sm leading-snug text-ink-muted">O sinal é cobrado em nome da sua conta do Mercado Pago e cai direto nela. A Eneven não recebe nem repassa esse dinheiro e não cobra comissão; as taxas do Mercado Pago seguem as da sua conta.</p>
          </div>
        </header>

        {!enabled ? (
          <>
            <button type="button" disabled aria-disabled="true" className={disabledButton}>Conectar Mercado Pago</button>
            <p className="m-0 text-sm text-ink-muted">Estamos finalizando esta função. Assim que estiver pronta, você conecta sua conta aqui.</p>
          </>
        ) : session.support ? (
          <p className="m-0 text-sm text-ink-muted">Indisponível no modo suporte.</p>
        ) : !account ? (
          <>
            {/* Link comum de propósito: é uma rota de servidor que redireciona ao Mercado Pago (navegação completa). */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/sinal/mercado-pago/conectar" className={primary}>Conectar Mercado Pago</a>
            <p className="m-0 text-xs text-ink-muted">Você entra na sua conta do Mercado Pago e autoriza o Eneven Agenda a criar as cobranças do sinal. Pode desconectar quando quiser.</p>
          </>
        ) : (
          <>
            <dl className="m-0 grid gap-1 text-sm">
              <div className="flex flex-wrap gap-x-2"><dt className="text-ink-muted">Conta:</dt><dd className="m-0 font-medium">{account.accountEmail ?? account.accountNickname ?? `Mercado Pago nº ${account.providerUserId}`}</dd></div>
              {!account.liveMode ? <div className="flex flex-wrap gap-x-2"><dt className="text-ink-muted">Modo:</dt><dd className="m-0 font-medium">Teste (pagamentos não são reais)</dd></div> : null}
            </dl>
            {!active ? <p role="alert" className="m-0 rounded-field border-l-[3px] border-danger bg-danger-soft px-4 py-3 text-sm">{account.lastError ?? "Precisa reconectar a conta do Mercado Pago."}</p> : null}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/api/sinal/mercado-pago/conectar" className={active ? `${button} border border-line bg-canvas` : primary}>{active ? "Trocar de conta" : "Reconectar Mercado Pago"}</a>
              <details className="sm:ml-auto">
                <summary className="min-h-11 cursor-pointer content-center text-sm text-ink-muted">Desconectar</summary>
                <form action={disconnectDepositAction} className="mt-3 flex flex-col gap-2">
                  <p className="m-0 text-sm">O sinal é desligado e o Eneven Agenda deixa de criar cobranças na sua conta. Para retirar a autorização também do lado do Mercado Pago, faça isso no app do Mercado Pago.</p>
                  <button type="submit" className="min-h-11 rounded-field border border-danger px-4 font-semibold text-danger">Confirmar desconexão</button>
                </form>
              </details>
            </div>
          </>
        )}
      </section>

      {enabled && !session.support ? (
        <DepositForm
          canEnable={active}
          initial={{
            enabled: rule.enabled,
            amountType: rule.amountType,
            fixed: rule.amountType === "fixed" ? (rule.fixedCents / 100).toFixed(2).replace(".", ",") : "",
            percent: rule.amountType === "percent" ? String(rule.percent) : "",
          }}
        />
      ) : null}
    </SettingsPageShell>
  );
}
