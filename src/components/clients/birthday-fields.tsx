import type { ReactNode } from "react";
import { FieldError } from "@/components/catalog/parts";
import { MONTHS } from "./view";

const SELECT =
  "h-12 min-w-0 flex-1 rounded-field border border-input bg-surface px-3 text-base text-foreground outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-invalid:border-danger";

/**
 * Aniversário em dois campos (dia e mês, sem ano). Usado no cadastro do painel e no formulário público
 * de agendamento. Os valores são texto ("" = não informado) para o `<select>` controlado.
 */
export function BirthdayFields({
  idPrefix,
  day,
  month,
  onDayChange,
  onMonthChange,
  error,
  hint,
}: {
  idPrefix: string;
  day: string;
  month: string;
  onDayChange: (value: string) => void;
  onMonthChange: (value: string) => void;
  error?: string;
  hint?: ReactNode;
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 text-sm font-semibold">
        Aniversário <span className="font-normal text-ink-muted">(opcional)</span>
      </legend>
      <div className="flex gap-3">
        <select
          aria-label="Dia do aniversário"
          value={day}
          onChange={(e) => onDayChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${idPrefix}-error` : hint ? `${idPrefix}-hint` : undefined}
          className={SELECT}
        >
          <option value="">Dia</option>
          {Array.from({ length: 31 }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
        <select
          aria-label="Mês do aniversário"
          value={month}
          onChange={(e) => onMonthChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${idPrefix}-error` : hint ? `${idPrefix}-hint` : undefined}
          className={`${SELECT} flex-[2]`}
        >
          <option value="">Mês</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </select>
      </div>
      {error ? (
        <FieldError id={`${idPrefix}-error`}>{error}</FieldError>
      ) : hint ? (
        <p id={`${idPrefix}-hint`} className="m-0 text-[0.8125rem] leading-snug text-ink-muted">
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}
