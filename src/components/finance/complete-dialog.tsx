"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBRL } from "@/lib/format";

export type PaymentMethodValue = "cash" | "pix" | "debit" | "credit" | "other";
export type Completion = { chargedCents: number; paymentMethod: PaymentMethodValue | null };

const METHODS: Array<{ value: PaymentMethodValue; label: string }> = [
  { value: "cash", label: "Dinheiro" },
  { value: "pix", label: "Pix" },
  { value: "debit", label: "Débito" },
  { value: "credit", label: "Crédito" },
  { value: "other", label: "Outro" },
];
const STORAGE_KEY = "eneven:last-payment-method";

/** "35", "35,5", "1.234,50" → centavos; `null` se não for um valor válido. */
export function parseMoneyToCents(input: string): number | null {
  const cleaned = input.replace(/r\$/i, "").replace(/\s/g, "");
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(cleaned)) return null;
  const normalized = /,/.test(cleaned) ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000) return null;
  return Math.round(value * 100);
}

const toField = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/**
 * Folha do "Atendido" quando o salão ligou o módulo financeiro: valor cobrado (já preenchido com o valor
 * do serviço) e forma de pagamento (opcional, lembra a última usada neste aparelho).
 */
export function CompleteDialog({
  open,
  totalCents,
  who,
  pending,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  totalCents: number;
  who: string;
  pending?: boolean;
  onConfirm: (completion: Completion) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="complete-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="m-auto w-[min(calc(100vw-2rem),26rem)] rounded-panel border border-line bg-surface p-6 text-foreground shadow-float backdrop:bg-ink/40"
    >
      {/* Só existe com a folha aberta: cada abertura começa do zero (valor do serviço e última forma usada). */}
      {open ? <CompleteForm totalCents={totalCents} who={who} pending={pending} onConfirm={onConfirm} onCancel={onCancel} /> : null}
    </dialog>
  );
}

function CompleteForm({
  totalCents,
  who,
  pending,
  onConfirm,
  onCancel,
}: {
  totalCents: number;
  who: string;
  pending?: boolean;
  onConfirm: (completion: Completion) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(toField(totalCents));
  const [method, setMethod] = useState<PaymentMethodValue | null>(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return METHODS.some((m) => m.value === saved) ? (saved as PaymentMethodValue) : null;
  });
  const cents = parseMoneyToCents(value);

  function submit() {
    if (cents === null) return;
    if (method) window.localStorage.setItem(STORAGE_KEY, method);
    onConfirm({ chargedCents: cents, paymentMethod: method });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col gap-4"
    >
      <h2 id="complete-title" className="font-display text-xl font-semibold">
        Atendimento concluído
      </h2>
      <p className="m-0 text-sm text-ink-muted">{who}. Valor do serviço: {formatBRL(totalCents)}.</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="charged">Valor cobrado (R$)</Label>
        <Input id="charged" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={cents === null ? true : undefined} aria-describedby="charged-hint" />
        <p id="charged-hint" className={`m-0 text-[0.8125rem] ${cents === null ? "text-danger" : "text-ink-muted"}`}>
          {cents === null ? "Informe um valor válido, como 80 ou 80,50." : "Mude se houve desconto ou acréscimo."}
        </p>
      </div>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium">Forma de pagamento (opcional)</legend>
        <div className="flex flex-wrap gap-2">
          {METHODS.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={method === m.value}
              onClick={() => setMethod(method === m.value ? null : m.value)}
              className="min-h-11 cursor-pointer rounded-full border border-line bg-surface px-4 text-sm font-semibold aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-primary"
            >
              {m.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="mt-1 flex gap-3">
        <Button type="button" variant="outline" onClick={onCancel} className="flex-1">
          Voltar
        </Button>
        <Button type="submit" disabled={pending || cents === null} className="flex-1">
          Marcar como atendido
        </Button>
      </div>
    </form>
  );
}
