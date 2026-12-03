"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  calculatePeriodAction,
  closeCommissionAction,
  createAdvanceAction,
  deleteAdvanceAction,
  saveRuleAction,
  type FinanceActionResult,
} from "@/app/painel/financeiro/actions";
import { parseMoneyToCents, type PaymentMethodValue } from "@/components/finance/complete-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { formatBRL } from "@/lib/format";

export type CommissionView = {
  period: { from: string; to: string };
  today: string;
  rows: Array<{
    professionalId: string;
    name: string;
    bookingsCount: number;
    grossCents: number;
    commissionCents: number;
    uncalculated: number;
    advancesCents: number;
    netCents: number;
  }>;
  rules: Array<{
    professionalId: string;
    name: string;
    active: boolean;
    percent: number | null;
    exceptions: Array<{ serviceId: string; serviceName: string; percent: number | null }>;
  }>;
  advances: Array<{ id: string; professionalId: string; professionalName: string; amountCents: number; date: string; note: string | null }>;
  closings: Array<{
    id: string;
    professionalName: string;
    periodStart: string;
    periodEnd: string;
    bookingsCount: number;
    grossCents: number;
    commissionCents: number;
    advancesCents: number;
    netCents: number;
    /** Dia do pagamento (aaaa-mm-dd) no fuso do salão. */
    paidAt: string;
    paidMethod: string | null;
    note: string | null;
  }>;
};

const METHODS: Array<{ value: PaymentMethodValue; label: string }> = [
  { value: "pix", label: "Pix" },
  { value: "cash", label: "Dinheiro" },
  { value: "debit", label: "Débito" },
  { value: "credit", label: "Crédito" },
  { value: "other", label: "Outro" },
];
const methodLabel = (v: string | null) => METHODS.find((m) => m.value === v)?.label ?? null;
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const SECTION = "flex flex-col gap-3 rounded-panel border border-line bg-surface p-4 sm:p-5";
const H2 = "m-0 font-display text-lg font-semibold";

function useRun() {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (work: () => Promise<FinanceActionResult>, after?: () => void) =>
    start(async () => {
      try {
        const result = await work();
        if (result.ok) {
          toast.show(result.message);
          after?.();
          router.refresh();
        } else toast.show(result.error, "error");
      } catch {
        toast.show("Não foi possível concluir agora. Tente novamente em instantes.", "error");
      }
    });
  return { run, pending };
}

export function CommissionsScreen({ view }: { view: CommissionView }) {
  return (
    <div className="flex flex-col gap-5">
      <ToPay view={view} />
      <Advances view={view} />
      <Rules view={view} />
      <History view={view} />
    </div>
  );
}

function ToPay({ view }: { view: CommissionView }) {
  const { run, pending } = useRun();
  const [closing, setClosing] = useState<CommissionView["rows"][number] | null>(null);
  const [method, setMethod] = useState<PaymentMethodValue | "">("pix");
  const [note, setNote] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const uncalculated = view.rows.reduce((n, r) => n + r.uncalculated, 0);

  function open(row: CommissionView["rows"][number]) {
    setClosing(row);
    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
    setClosing(null);
  }

  return (
    <section className={SECTION} aria-labelledby="topay">
      <h2 id="topay" className={H2}>A pagar no período</h2>
      <p className="m-0 text-sm text-ink-muted">Atendimentos marcados como “Atendido” entre {ddmm(view.period.from)} e {ddmm(view.period.to)} que ainda não entraram em nenhum fechamento.</p>
      {uncalculated > 0 ? (
        <div role="status" className="flex flex-col gap-2 rounded-field border-l-[3px] border-primary bg-primary-soft px-4 py-3 text-sm">
          <span>{uncalculated} atendimento{uncalculated === 1 ? "" : "s"} do período sem comissão calculada (feitos antes de ligar as comissões ou sem porcentagem definida). O cálculo usa as porcentagens de agora.</span>
          <Button type="button" variant="outline" disabled={pending} onClick={() => run(() => calculatePeriodAction(view.period))} className="self-start">
            Calcular atendimentos
          </Button>
        </div>
      ) : null}
      {view.rows.length === 0 ? (
        <p className="m-0 text-sm text-ink-muted">Nada a pagar neste período.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {view.rows.map((r) => (
            <li key={r.professionalId} className="flex flex-col gap-3 rounded-field border border-line p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-semibold">{r.name}</span>
                {r.bookingsCount === 0 && r.uncalculated > 0 && r.advancesCents === 0 ? (
                  <span className="text-sm text-ink-muted">{r.uncalculated} atendimento{r.uncalculated === 1 ? "" : "s"} aguardando o cálculo da comissão.</span>
                ) : (
                  <>
                    <span className="text-sm text-ink-muted">
                      {r.bookingsCount} atendimento{r.bookingsCount === 1 ? "" : "s"} · {formatBRL(r.grossCents)} cobrado · comissão {formatBRL(r.commissionCents)}
                      {r.advancesCents > 0 ? ` · vales −${formatBRL(r.advancesCents)}` : ""}
                    </span>
                    <span className="text-base font-semibold tabular-nums">A pagar: {formatBRL(Math.max(r.netCents, 0))}</span>
                  </>
                )}
                {r.netCents < 0 ? <span className="text-[0.8125rem] text-danger">Os vales passam da comissão em {formatBRL(-r.netCents)}. Apague ou reduza um vale para poder fechar.</span> : null}
              </div>
              <Button type="button" disabled={pending || r.uncalculated > 0 || r.netCents < 0 || (r.bookingsCount === 0 && r.advancesCents === 0)} onClick={() => open(r)} className="sm:shrink-0">
                Fechar e marcar como pago
              </Button>
            </li>
          ))}
        </ul>
      )}

      <dialog
        ref={dialog}
        aria-labelledby="close-title"
        onClose={() => setClosing(null)}
        className="m-auto w-[min(calc(100vw-2rem),26rem)] rounded-panel border border-line bg-surface p-6 text-foreground shadow-float backdrop:bg-ink/40"
      >
        {closing ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => closeCommissionAction({ professionalId: closing.professionalId, from: view.period.from, to: view.period.to, paidMethod: method || null, note }),
                close,
              );
            }}
          >
            <h2 id="close-title" className="font-display text-xl font-semibold">Fechar comissão de {closing.name}</h2>
            <p className="m-0 text-sm text-ink-muted">
              {closing.bookingsCount} atendimento{closing.bookingsCount === 1 ? "" : "s"}, comissão {formatBRL(closing.commissionCents)}
              {closing.advancesCents > 0 ? `, menos vales ${formatBRL(closing.advancesCents)}` : ""}. Total pago: <strong>{formatBRL(closing.netCents)}</strong>. Depois de fechar, esses atendimentos não podem mais ser desfeitos.
            </p>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="paid-method">Como foi pago</Label>
              <Select id="paid-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethodValue | "")}>
                <option value="">Não informar</option>
                {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="close-note">Observação (opcional)</Label>
              <Input id="close-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div className="flex gap-3">
              <Button type="button" variant="outline" onClick={close} className="flex-1">Voltar</Button>
              <Button type="submit" disabled={pending} className="flex-1">Confirmar pagamento</Button>
            </div>
          </form>
        ) : null}
      </dialog>
    </section>
  );
}

function Advances({ view }: { view: CommissionView }) {
  const { run, pending } = useRun();
  const [pro, setPro] = useState(view.rules[0]?.professionalId ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(view.today);
  const [note, setNote] = useState("");
  const cents = parseMoneyToCents(amount);

  return (
    <section className={SECTION} aria-labelledby="advances">
      <h2 id="advances" className={H2}>Vales</h2>
      <p className="m-0 text-sm text-ink-muted">Adiantamentos dados à equipe. São descontados automaticamente no próximo fechamento do profissional.</p>
      {view.advances.length > 0 ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {view.advances.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 border-t border-line/60 py-2.5 first:border-t-0">
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold">{a.professionalName} · {formatBRL(a.amountCents)}</span>
                <span className="text-[0.8125rem] text-ink-muted">{ddmm(a.date)}{a.note ? ` · ${a.note}` : ""}</span>
              </span>
              <Button type="button" variant="outline" disabled={pending} onClick={() => run(() => deleteAdvanceAction(a.id))} aria-label={`Apagar vale de ${a.professionalName}, ${formatBRL(a.amountCents)}`}>Apagar</Button>
            </li>
          ))}
        </ul>
      ) : <p className="m-0 text-sm text-ink-muted">Nenhum vale em aberto.</p>}
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (cents === null || cents <= 0) return;
          run(() => createAdvanceAction({ professionalId: pro, amountCents: cents, date, note }), () => { setAmount(""); setNote(""); });
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="adv-pro">Profissional</Label>
          <Select id="adv-pro" value={pro} onChange={(e) => setPro(e.target.value)}>
            {view.rules.map((r) => <option key={r.professionalId} value={r.professionalId}>{r.name}</option>)}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="adv-amount">Valor (R$)</Label>
          <Input id="adv-amount" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={amount !== "" && cents === null ? true : undefined} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="adv-date">Data</Label>
          <Input id="adv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="adv-note">Observação (opcional)</Label>
          <Input id="adv-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Button type="submit" disabled={pending || !pro || cents === null || cents <= 0} className="sm:col-span-2 sm:w-fit">Registrar vale</Button>
      </form>
    </section>
  );
}

function Rules({ view }: { view: CommissionView }) {
  return (
    <section className={SECTION} aria-labelledby="rules">
      <h2 id="rules" className={H2}>Porcentagens</h2>
      <p className="m-0 text-sm text-ink-muted">
        Defina a comissão de cada profissional e, se quiser, uma exceção por serviço (vale a do serviço). Mudar aqui vale só para os próximos atendimentos; os que já foram marcados como atendidos mantêm o valor calculado. Deixe em branco para “sem comissão”.
      </p>
      {view.rules.length === 0 ? <p className="m-0 text-sm text-ink-muted">Cadastre profissionais na tela Equipe.</p> : null}
      {view.rules.map((r) => <RuleCard key={`${r.professionalId}:${r.percent}:${r.exceptions.map((e) => e.percent).join(",")}`} rule={r} />)}
    </section>
  );
}

function RuleCard({ rule }: { rule: CommissionView["rules"][number] }) {
  const { run, pending } = useRun();
  const [percent, setPercent] = useState(rule.percent === null ? "" : String(rule.percent));
  const [exceptions, setExceptions] = useState<Record<string, string>>(
    Object.fromEntries(rule.exceptions.map((e) => [e.serviceId, e.percent === null ? "" : String(e.percent)])),
  );
  return (
    <form
      className="flex flex-col gap-3 rounded-field border border-line p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveRuleAction({ professionalId: rule.professionalId, percent, exceptions }));
      }}
    >
      <div className="flex items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`pct-${rule.professionalId}`}>{rule.name}{rule.active ? "" : " (inativo)"}: comissão (%)</Label>
          <Input id={`pct-${rule.professionalId}`} inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)} className="w-28" />
        </div>
        <Button type="submit" disabled={pending}>Salvar</Button>
      </div>
      {rule.exceptions.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-primary">Exceções por serviço</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {rule.exceptions.map((x) => (
              <div key={x.serviceId} className="flex flex-col gap-1">
                <Label htmlFor={`ex-${rule.professionalId}-${x.serviceId}`} className="text-[0.8125rem]">{x.serviceName} (%)</Label>
                <Input id={`ex-${rule.professionalId}-${x.serviceId}`} inputMode="numeric" placeholder={percent || "—"} value={exceptions[x.serviceId] ?? ""} onChange={(e) => setExceptions({ ...exceptions, [x.serviceId]: e.target.value })} className="w-28" />
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </form>
  );
}

function History({ view }: { view: CommissionView }) {
  return (
    <section className={SECTION} aria-labelledby="history">
      <h2 id="history" className={H2}>Fechamentos anteriores</h2>
      {view.closings.length === 0 ? (
        <p className="m-0 text-sm text-ink-muted">Nenhum fechamento ainda.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {view.closings.map((c) => (
            <li key={c.id} className="flex flex-col gap-0.5 border-t border-line/60 py-2.5 first:border-t-0">
              <span className="font-semibold">{c.professionalName} · {formatBRL(c.netCents)} pagos</span>
              <span className="text-[0.8125rem] text-ink-muted">
                {ddmm(c.periodStart)} a {ddmm(c.periodEnd)} · {c.bookingsCount} atendimento{c.bookingsCount === 1 ? "" : "s"} · comissão {formatBRL(c.commissionCents)}
                {c.advancesCents > 0 ? ` · vales −${formatBRL(c.advancesCents)}` : ""}
                {methodLabel(c.paidMethod) ? ` · ${methodLabel(c.paidMethod)}` : ""} · pago em {ddmm(c.paidAt)}
                {c.note ? ` · ${c.note}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
