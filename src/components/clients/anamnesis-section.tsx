"use client";

import { AlertTriangle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { deleteAnamnesisAction, saveAnamnesisAction } from "@/app/painel/clientes/anamnese-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { LIMITS, type AnamnesisAnswer, type AnamnesisField } from "@/lib/anamnesis";

export type AnamnesisView = {
  fields: AnamnesisField[];
  record: { answers: AnamnesisAnswer[]; updatedAt: string } | null;
  canDelete: boolean;
};

type Draft = Record<string, unknown>;

/** Respostas salvas -> rascunho do formulário (só campos que ainda existem no modelo). */
function draftFrom(fields: AnamnesisField[], answers: AnamnesisAnswer[]): Draft {
  const draft: Draft = {};
  for (const f of fields) {
    const a = answers.find((x) => x.id === f.id && x.type === f.type);
    if (!a) continue;
    draft[f.id] = f.type === "yesno" ? { value: a.value, detail: a.detail ?? "" } : a.value;
  }
  return draft;
}

const answerText = (a: AnamnesisAnswer) =>
  a.type === "yesno" ? (a.value === "yes" ? `Sim${a.detail ? ` — ${a.detail}` : ""}` : "Não") : Array.isArray(a.value) ? a.value.join(", ") : a.value;

export function AnamnesisSection({ customerId, view, canEdit }: { customerId: string; view: AnamnesisView; canEdit: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const { record } = view;
  const alerts = record?.answers.filter((a) => a.alert) ?? [];

  return (
    <section
      aria-labelledby="titulo-anamnese"
      className="flex flex-col gap-2 max-lg:rounded-[14px] max-lg:border max-lg:border-line max-lg:bg-surface max-lg:px-3.5 max-lg:py-3"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="titulo-anamnese" className="text-[0.9375rem] font-semibold">Ficha de anamnese</h2>
        {canEdit ? (
          <button
            type="button"
            className="min-h-8 cursor-pointer text-sm font-semibold text-primary hover:underline"
            onClick={() => {
              setEditing(true);
              dialog.current?.showModal();
            }}
          >
            {record ? "Editar ficha" : "Preencher ficha"}
          </button>
        ) : null}
      </div>

      {alerts.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Atenção">
          {alerts.map((a) => (
            <li key={a.id} className="flex items-center gap-1 rounded-full bg-danger/10 px-2.5 py-1 text-[0.8125rem] font-semibold text-danger">
              <AlertTriangle className="size-3.5" aria-hidden="true" />
              {a.label.replace(/\?$/, "")}: {answerText(a).replace(/^Sim — /, "")}
            </li>
          ))}
        </ul>
      ) : null}

      {record ? (
        <>
          <dl className="m-0 flex flex-col">
            {record.answers.map((a) => (
              <div key={a.id} className="flex flex-col gap-0.5 border-t border-line/60 py-2">
                <dt className="text-[0.8125rem] text-ink-muted">{a.label}</dt>
                <dd className="m-0 whitespace-pre-wrap break-words text-[0.9375rem]">{answerText(a)}</dd>
              </div>
            ))}
          </dl>
          <p className="m-0 text-[0.8125rem] text-ink-muted">Atualizada em {record.updatedAt}</p>
        </>
      ) : (
        <p className="m-0 text-sm text-ink-muted">Ainda não preenchida.</p>
      )}

      <dialog
        ref={dialog}
        aria-labelledby="titulo-anamnese-form"
        onClose={() => setEditing(false)}
        className="m-auto max-h-[90dvh] w-[min(560px,calc(100vw-2rem))] overflow-y-auto rounded-panel border border-line bg-surface p-0 text-foreground backdrop:bg-black/40"
      >
        {editing ? (
          <AnamnesisForm
            customerId={customerId}
            view={view}
            onClose={() => dialog.current?.close()}
          />
        ) : null}
      </dialog>
    </section>
  );
}

function AnamnesisForm({ customerId, view, onClose }: { customerId: string; view: AnamnesisView; onClose: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(view.fields, view.record?.answers ?? []));
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = (id: string, value: unknown) => setDraft((d) => ({ ...d, [id]: value }));

  function submit() {
    setErrors({});
    setFormError(null);
    start(async () => {
      const result = await saveAnamnesisAction(customerId, draft, consent).catch(() => null);
      if (!result) return setFormError("Não foi possível concluir agora. Tente novamente em instantes.");
      if (result.ok) {
        toast.show(result.message);
        onClose();
        router.refresh();
      } else {
        setErrors(result.fieldErrors ?? {});
        setFormError(result.error);
      }
    });
  }

  function remove() {
    if (!window.confirm("Apagar a ficha de anamnese deste cliente? Isso não pode ser desfeito.")) return;
    start(async () => {
      const result = await deleteAnamnesisAction(customerId).catch(() => null);
      if (result?.ok) {
        toast.show(result.message);
        onClose();
        router.refresh();
      } else setFormError(result?.error ?? "Não foi possível concluir agora. Tente novamente em instantes.");
    });
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h2 id="titulo-anamnese-form" className="m-0 font-display text-xl font-semibold">Ficha de anamnese</h2>

      {view.fields.map((f) => {
        const err = errors[f.id];
        const id = `anm-${f.id}`;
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
                <Input id={id} value={(draft[f.id] as string) ?? ""} maxLength={LIMITS.short} aria-invalid={invalid} onChange={(e) => set(f.id, e.target.value)} />
              </>
            ) : f.type === "long" ? (
              <>
                {label}
                <Textarea id={id} rows={3} value={(draft[f.id] as string) ?? ""} maxLength={LIMITS.long} aria-invalid={invalid} onChange={(e) => set(f.id, e.target.value)} />
              </>
            ) : f.type === "choice" ? (
              <>
                {label}
                <Select id={id} value={(draft[f.id] as string) ?? ""} aria-invalid={invalid} onChange={(e) => set(f.id, e.target.value)}>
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
                        onChange={(e) => set(f.id, e.target.checked ? [...list, o] : list.filter((x) => x !== o))}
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
                onChange={(v) => set(f.id, v)}
                invalid={Boolean(err)}
              />
            )}
            {err ? <p role="alert" className="m-0 text-[0.8125rem] text-danger">{err}</p> : null}
          </div>
        );
      })}

      {!view.record ? (
        <label className="flex cursor-pointer items-start gap-2 rounded-field bg-canvas p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>Confirmo que o cliente informou estes dados e autorizou o registro para o atendimento.</span>
        </label>
      ) : null}

      {formError ? <p role="alert" className="m-0 text-sm text-danger">{formError}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending || (!view.record && !consent)}>Salvar ficha</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>Cancelar</Button>
        {view.record && view.canDelete ? (
          <Button type="button" variant="outline" disabled={pending} onClick={remove} className="ml-auto">Apagar ficha</Button>
        ) : null}
      </div>
    </form>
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
