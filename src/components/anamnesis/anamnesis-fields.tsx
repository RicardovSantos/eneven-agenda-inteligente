"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { LIMITS, type AnamnesisField } from "@/lib/anamnesis";

export type Draft = Record<string, unknown>;

/**
 * Perguntas da ficha de anamnese (ficha do cliente no painel e formulário do agendamento público).
 * `errors` é indexado por `errorPrefix + id`; `idPrefix` evita ids repetidos na página.
 */
export function AnamnesisFields({
  fields,
  draft,
  errors,
  idPrefix,
  errorPrefix = "",
  onChange,
}: {
  fields: AnamnesisField[];
  draft: Draft;
  errors: Record<string, string>;
  idPrefix: string;
  errorPrefix?: string;
  onChange: (id: string, value: unknown) => void;
}) {
  return (
    <>
    {fields.map((f) => {
        const err = errors[`${errorPrefix}${f.id}`];
        const id = `${idPrefix}-${f.id}`;
        const label = (
          <Label htmlFor={id}>
            {f.label}
            {f.required ? <span aria-hidden="true"> *</span> : null}
          </Label>
        );
        const invalid = err ? true : undefined;
        return (
          <div key={f.id} className="flex flex-col gap-1.5">
            {f.type === "short" ? (
              <>
                {label}
                <Input id={id} value={(draft[f.id] as string) ?? ""} maxLength={LIMITS.short} aria-invalid={invalid} onChange={(e) => onChange(f.id, e.target.value)} />
              </>
            ) : f.type === "long" ? (
              <>
                {label}
                <Textarea id={id} rows={3} value={(draft[f.id] as string) ?? ""} maxLength={LIMITS.long} aria-invalid={invalid} onChange={(e) => onChange(f.id, e.target.value)} />
              </>
            ) : f.type === "choice" ? (
              <>
                {label}
                <Select id={id} value={(draft[f.id] as string) ?? ""} aria-invalid={invalid} onChange={(e) => onChange(f.id, e.target.value)}>
                  <option value="">Selecione</option>
                  {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </Select>
              </>
            ) : f.type === "multi" ? (
              <fieldset className="m-0 flex flex-col gap-0.5 border-0 p-0">
                <legend className="mb-1 p-0 text-sm font-semibold">
                  {f.label}
                  {f.required ? <span aria-hidden="true"> *</span> : null}
                </legend>
                {f.options.map((o) => {
                  const list = (draft[f.id] as string[] | undefined) ?? [];
                  return (
                    <label key={o} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-5"
                        checked={list.includes(o)}
                        onChange={(e) => onChange(f.id, e.target.checked ? [...list, o] : list.filter((x) => x !== o))}
                      />
                      {o}
                    </label>
                  );
                })}
              </fieldset>
            ) : (
              <YesNo
                field={f}
                value={(draft[f.id] as { value?: string; detail?: string } | undefined) ?? {}}
                onChange={(v) => onChange(f.id, v)}
                invalid={Boolean(err)}
              />
            )}
            {err ? <p role="alert" className="m-0 text-[0.8125rem] text-danger">{err}</p> : null}
          </div>
        );
      })}
    </>
  );
}

function YesNo({
  field,
  value,
  onChange,
  invalid,
}: {
  field: AnamnesisField;
  value: { value?: string; detail?: string };
  onChange: (v: { value?: string; detail?: string }) => void;
  invalid: boolean;
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" aria-invalid={invalid || undefined}>
      <legend className="mb-1 p-0 text-sm font-semibold">
        {field.label}
        {field.required ? <span aria-hidden="true"> *</span> : null}
      </legend>
      <div className="flex gap-2">
        {[["yes", "Sim"], ["no", "Não"]].map(([v, text]) => (
          <button
            key={v}
            type="button"
            aria-pressed={value.value === v}
            onClick={() => onChange({ ...value, value: v })}
            className={`min-h-11 min-w-20 cursor-pointer rounded-field border px-4 text-sm font-semibold ${value.value === v ? "border-primary bg-primary text-primary-foreground" : "border-line bg-surface"}`}
          >
            {text}
          </button>
        ))}
      </div>
      {field.detail && value.value === "yes" ? (
        <Input aria-label={`Qual? (${field.label})`} placeholder="Qual?" value={value.detail ?? ""} maxLength={LIMITS.detail} onChange={(e) => onChange({ ...value, detail: e.target.value })} />
      ) : null}
    </fieldset>
  );
}
