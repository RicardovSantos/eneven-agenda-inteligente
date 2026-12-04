"use client";

import { useState, useTransition } from "react";
import { endDiscountAction, grantDiscountAction } from "@/app/admin/actions";
import { ConfirmDialog } from "@/components/catalog/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { formatBRL } from "@/lib/format";
import { applyDiscount, PRICE_FLOOR_CENTS } from "@/server/billing/discount-math";

export type DiscountCardData = {
  planId: string;
  planName: string;
  planPriceCents: number;
  /** Valor da próxima cobrança hoje (com o desconto, se houver). */
  effectivePriceCents: number;
  active: null | {
    sourceLabel: string; kindLabel: string; startLabel: string; endLabel: string; reason: string;
  };
  /** Cartão ativo: o valor guardado bate com o esperado? `null` = sem assinatura no cartão. */
  card: null | { priceLabel: string; synced: boolean };
  history: Array<{ id: string; label: string }>;
};

const FIELD = "flex flex-col gap-1.5";

/** "55,00" ou "55.00" → centavos; `null` se não for um valor em reais válido. */
function parseReais(text: string): number | null {
  const normalized = text.trim().replace(/^R\$\s*/, "").replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

const dateBR = (iso: string) => iso.split("-").reverse().join("/");

/** Cartão "Preço combinado" da ficha: define um preço especial (ou percentual) por um período e acompanha o cartão. */
export function DiscountCard({ tenantId, data }: { tenantId: string; data: DiscountCardData }) {
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<"fixed_price" | "percent">("fixed_price");
  const [valueText, setValueText] = useState("");
  const [durationType, setDurationType] = useState<"months" | "date">("months");
  const [months, setMonths] = useState("12");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");

  const value = kind === "fixed_price" ? parseReais(valueText) : /^\d{1,2}$/.test(valueText.trim()) ? Number(valueText.trim()) : null;
  const monthsNumber = Number(months);
  const valid = value !== null && reason.trim().length > 0 && (durationType === "months" ? Number.isInteger(monthsNumber) && monthsNumber >= 1 && monthsNumber <= 36 : /^\d{4}-\d{2}-\d{2}$/.test(endsAt));

  let preview: string | null = null;
  if (value !== null && value > 0) {
    const applied = applyDiscount(data.planPriceCents, { id: "preview", kind, value, planId: data.planId, endsAt: null, status: "active" }, data.planId, new Date());
    if (applied.discountId) {
      const duration = durationType === "months" && Number.isInteger(monthsNumber) && monthsNumber > 0
        ? `por ${monthsNumber} ${monthsNumber === 1 ? "cobrança" : "cobranças"}; economia de ${formatBRL((data.planPriceCents - applied.priceCents) * monthsNumber)}`
        : durationType === "date" && endsAt ? `até ${dateBR(endsAt)}` : null;
      if (duration) preview = `Vai cobrar ${formatBRL(applied.priceCents)}/mês ${duration}; depois volta a ${formatBRL(data.planPriceCents)}.`;
    } else {
      preview = `Esse valor não baixa o preço do plano (${formatBRL(data.planPriceCents)}).`;
    }
  }

  const submit = (replace: boolean) =>
    startTransition(async () => {
      setError(null);
      const result = await grantDiscountAction(tenantId, { kind, value, months: durationType === "months" ? monthsNumber : null, endsAt: durationType === "date" ? endsAt : null, reason, replace });
      setConfirmReplace(false);
      if (result.ok) {
        show(result.message, "success");
        setOpen(false);
        setValueText("");
        setReason("");
      } else {
        setError(result.error);
      }
    });

  const end = () =>
    startTransition(async () => {
      const result = await endDiscountAction(tenantId);
      show(result.ok ? result.message : result.error, result.ok ? "success" : "error");
      setConfirmEnd(false);
    });

  return (
    <section aria-labelledby="t-preco" className="flex flex-col gap-4 rounded-panel border border-line bg-surface px-5 py-5 sm:px-6">
      <h2 id="t-preco" className="font-display text-xl font-semibold">Preço combinado</h2>

      {data.active ? (
        <>
          <dl className="m-0 grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-y-2.5 text-[0.9375rem] sm:grid-cols-[140px_minmax(0,1fr)]">
            <dt className="text-ink-muted">Cobra</dt>
            <dd className="m-0 font-semibold tabular-nums">{formatBRL(data.effectivePriceCents)}/mês <span className="font-normal text-ink-muted">(plano {data.planName}: {formatBRL(data.planPriceCents)})</span></dd>
            <dt className="text-ink-muted">Desconto</dt>
            <dd className="m-0 font-semibold">{data.active.kindLabel}</dd>
            <dt className="text-ink-muted">Origem</dt>
            <dd className="m-0 font-semibold">{data.active.sourceLabel}</dd>
            <dt className="text-ink-muted">Início</dt>
            <dd className="m-0 font-semibold tabular-nums">{data.active.startLabel}</dd>
            <dt className="text-ink-muted">Fim</dt>
            <dd className="m-0 font-semibold tabular-nums">{data.active.endLabel}</dd>
            <dt className="text-ink-muted">Motivo</dt>
            <dd className="m-0 break-words">{data.active.reason}</dd>
            {data.card ? (
              <>
                <dt className="text-ink-muted">Cartão</dt>
                <dd className="m-0 font-semibold">
                  {data.card.synced ? `valor no provedor: ${data.card.priceLabel} ✓` : `sincronização pendente (no provedor: ${data.card.priceLabel})`}
                </dd>
              </>
            ) : null}
          </dl>
          <div className="flex flex-wrap gap-2.5">
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen((v) => !v)} className="px-4 text-[0.9375rem]">Substituir</Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirmEnd(true)} className="px-4 text-[0.9375rem] text-[#C2410C] dark:text-danger">Encerrar</Button>
          </div>
        </>
      ) : (
        <>
          <p className="m-0 text-[0.9375rem] text-ink-muted">Sem preço combinado. Cobra o preço do plano ({formatBRL(data.planPriceCents)}).</p>
          {!open ? <Button type="button" disabled={pending} onClick={() => setOpen(true)} className="w-fit px-4 text-[0.9375rem]">Combinar preço</Button> : null}
        </>
      )}

      {open ? (
        <form
          className="flex flex-col gap-4 border-t border-line/70 pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (data.active) setConfirmReplace(true);
            else submit(false);
          }}
        >
          <div className={FIELD}>
            <Label htmlFor="d-tipo" className="text-sm font-semibold">Tipo</Label>
            <Select id="d-tipo" value={kind} onChange={(e) => { setKind(e.target.value as "fixed_price" | "percent"); setValueText(""); }}>
              <option value="fixed_price">Preço fixo por mês</option>
              <option value="percent">Percentual de desconto</option>
            </Select>
          </div>
          <div className={FIELD}>
            <Label htmlFor="d-valor" className="text-sm font-semibold">{kind === "fixed_price" ? "Preço por mês (R$)" : "Desconto (%)"}</Label>
            <Input id="d-valor" inputMode={kind === "fixed_price" ? "decimal" : "numeric"} autoComplete="off" value={valueText} onChange={(e) => setValueText(e.target.value)} placeholder={kind === "fixed_price" ? "55,00" : "20"} aria-describedby="d-valor-ajuda" />
            <span id="d-valor-ajuda" className="text-[0.8125rem] text-ink-muted">
              {kind === "fixed_price" ? `Entre ${formatBRL(PRICE_FLOOR_CENTS)} e menos que ${formatBRL(data.planPriceCents)}; vale só no plano ${data.planName}.` : "De 1 a 90%; vale em qualquer plano."}
            </span>
          </div>
          <div className={FIELD}>
            <Label htmlFor="d-duracao" className="text-sm font-semibold">Duração</Label>
            <Select id="d-duracao" value={durationType} onChange={(e) => setDurationType(e.target.value as "months" | "date")}>
              <option value="months">Número de cobranças (conta a partir do 1º pagamento)</option>
              <option value="date">Até uma data</option>
            </Select>
            {durationType === "months" ? (
              <Input aria-label="Quantidade de cobranças" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} placeholder="12" />
            ) : (
              <Input aria-label="Data de fim" type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            )}
          </div>
          <div className={FIELD}>
            <Label htmlFor="d-motivo" className="text-sm font-semibold">Motivo (obrigatório)</Label>
            <Textarea id="d-motivo" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: cliente fechou por 1 ano" />
          </div>
          {preview ? <p className="m-0 rounded-field bg-primary-soft p-3 text-sm font-medium text-primary" aria-live="polite">{preview}</p> : null}
          {error ? <p role="alert" className="m-0 rounded-field bg-danger-soft p-3 text-sm text-[#9A3412] dark:text-[#fb923c]">{error}</p> : null}
          <div className="flex flex-wrap gap-2.5">
            <Button type="submit" disabled={pending || !valid} className="px-4 text-[0.9375rem]">{data.active ? "Substituir preço" : "Salvar preço combinado"}</Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => { setOpen(false); setError(null); }} className="px-4 text-[0.9375rem]">Cancelar</Button>
          </div>
        </form>
      ) : null}

      {data.history.length > 0 ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-2 text-ink-muted">Histórico ({data.history.length})</summary>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 pt-1">{data.history.map((item) => <li key={item.id}>{item.label}</li>)}</ul>
        </details>
      ) : null}

      <ConfirmDialog open={confirmEnd} titleId="encerrar-preco-titulo" title="Encerrar o preço combinado?" confirmLabel="Encerrar" pending={pending} onCancel={() => setConfirmEnd(false)} onConfirm={end}>
        O estabelecimento volta a pagar o preço do plano ({formatBRL(data.planPriceCents)}). No cartão, o valor muda no provedor antes da próxima cobrança.
      </ConfirmDialog>
      <ConfirmDialog open={confirmReplace} titleId="substituir-preco-titulo" title="Substituir o preço combinado?" confirmLabel="Substituir" pending={pending} onCancel={() => setConfirmReplace(false)} onConfirm={() => submit(true)}>
        O preço combinado atual é encerrado e este novo começa no lugar dele. A duração do novo conta a partir do próximo pagamento.
      </ConfirmDialog>
    </section>
  );
}
