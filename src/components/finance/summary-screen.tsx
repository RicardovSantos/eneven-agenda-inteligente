import { EXPENSE_LABELS } from "@/lib/expense-categories";
import { formatBRL } from "@/lib/format";
import type { FinanceSummary } from "@/server/finance/summary";

const METHOD_LABELS: Record<string, string> = { cash: "Dinheiro", pix: "Pix", debit: "Débito", credit: "Crédito", other: "Outro" };
const SECTION = "flex flex-col gap-3 rounded-panel border border-line bg-surface p-4 sm:p-5";
const H2 = "m-0 font-display text-lg font-semibold";

function Delta({ now, before }: { now: number; before: number }) {
  if (before === 0 && now === 0) return null;
  if (before === 0) return <span className="text-[0.8125rem] text-ink-muted">Mês anterior sem lançamentos</span>;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  const word = pct === 0 ? "igual ao" : pct > 0 ? `${pct}% acima do` : `${Math.abs(pct)}% abaixo do`;
  return <span className="text-[0.8125rem] text-ink-muted">{word} mês anterior ({formatBRL(before)})</span>;
}

function Row({ label, cents, strong, hint }: { label: string; cents: number; strong?: boolean; hint?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-2 ${strong ? "border-t border-line pt-3 font-semibold" : ""}`}>
      <span className="flex min-w-0 flex-col">
        <span>{label}</span>
        {hint ? <span className="text-[0.8125rem] font-normal text-ink-muted">{hint}</span> : null}
      </span>
      <span className="whitespace-nowrap tabular-nums">{formatBRL(cents)}</span>
    </div>
  );
}

export function SummaryScreen({ summary, commissionsEnabled, paymentsEnabled }: { summary: FinanceSummary; commissionsEnabled: boolean; paymentsEnabled: boolean }) {
  const { current: c, previous: p } = summary;
  const empty = c.completedCount === 0 && c.expensesCents === 0;
  return (
    <div className="flex flex-col gap-5">
      <section className={SECTION} aria-labelledby="result">
        <h2 id="result" className={H2}>Resultado do mês</h2>
        <p className="m-0 text-sm text-ink-muted">Conta simples só com o que foi lançado aqui: atendimentos marcados como “Atendido”, comissões calculadas e despesas registradas. Não é contabilidade nem considera impostos.</p>
        {empty ? <p role="status" className="m-0 rounded-field bg-primary-soft px-4 py-3 text-sm">Nada lançado neste mês ainda. Marque atendimentos como “Atendido” e registre as despesas para ver o resultado.</p> : null}
        <div className="flex flex-col">
          <Row label="Receita dos atendimentos" cents={c.revenueCents} hint={`${c.completedCount} atendimento${c.completedCount === 1 ? "" : "s"}`} />
          {commissionsEnabled || c.commissionCents > 0 ? <Row label="Comissões" cents={0 - c.commissionCents} hint={c.uncalculatedCount > 0 ? `${c.uncalculatedCount} atendimento${c.uncalculatedCount === 1 ? "" : "s"} sem comissão calculada, fora desta conta` : undefined} /> : null}
          <Row label="Despesas" cents={0 - c.expensesCents} />
          <Row label="Resultado" cents={c.resultCents} strong />
        </div>
        <Delta now={c.resultCents} before={p.resultCents} />
      </section>

      {paymentsEnabled || c.byMethod.some((m) => m.method !== null) ? (
      <section className={SECTION} aria-labelledby="methods">
        <h2 id="methods" className={H2}>Receita por forma de pagamento</h2>
        {c.byMethod.length === 0 ? (
          <p className="m-0 text-sm text-ink-muted">Sem atendimentos no mês.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {c.byMethod.map((m) => (
              <li key={m.method ?? "none"} className="border-t border-line/60 first:border-t-0">
                <Row label={m.method ? METHOD_LABELS[m.method] ?? "Outro" : "Não informado"} cents={m.cents} hint={`${m.count} atendimento${m.count === 1 ? "" : "s"}`} />
              </li>
            ))}
          </ul>
        )}
      </section>
      ) : null}

      <section className={SECTION} aria-labelledby="cats">
        <h2 id="cats" className={H2}>Despesas por categoria</h2>
        {c.byCategory.length === 0 ? (
          <p className="m-0 text-sm text-ink-muted">Nenhuma despesa registrada no mês.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {c.byCategory.map((x) => (
              <li key={x.category} className="border-t border-line/60 first:border-t-0">
                <Row label={EXPENSE_LABELS[x.category]} cents={x.cents} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
