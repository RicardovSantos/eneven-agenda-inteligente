"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useActionState, useState } from "react";
import { saveAnamnesisSettingsAction, type AnamnesisFormState } from "@/app/painel/configuracoes/anamnese/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToastOnResult } from "@/components/ui/toast";
import {
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  MAX_FIELDS,
  STARTER_FIELDS,
  type AnamnesisField,
  type FieldType,
} from "@/lib/anamnesis";
import { FormFooter, useSettingsForm } from "./settings-save";
import { SettingsSection } from "./settings-section";

const newId = () => `campo_${Math.random().toString(36).slice(2, 10)}`;
const CHECK = "flex min-h-11 cursor-pointer items-center gap-2 text-sm";

export function AnamnesisForm({ initial }: { initial: { enabled: boolean; fields: AnamnesisField[] } }) {
  const [state, formAction, pending] = useActionState<AnamnesisFormState, FormData>(saveAnamnesisSettingsAction, {});
  useToastOnResult(state);
  const { setFormElement, onSubmit } = useSettingsForm({ pending, action: formAction });
  const [enabled, setEnabled] = useState(initial.enabled);
  const [fields, setFields] = useState<AnamnesisField[]>(initial.fields);
  // Opções em edição como texto (uma por linha), para o cursor não pular a cada tecla.
  const [optionsText, setOptionsText] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.fields.map((f) => [f.id, f.options.join("\n")])),
  );

  const update = (id: string, patch: Partial<AnamnesisField>) =>
    setFields((list) => list.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const move = (index: number, delta: number) =>
    setFields((list) => {
      const target = index + delta;
      if (target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  const optionsOf = (f: AnamnesisField) =>
    (optionsText[f.id] ?? "").split("\n").map((o) => o.trim()).filter((o) => o !== "");
  // O que vai para o servidor: opções vêm do texto digitado.
  const payload = fields.map((f) => (f.type === "choice" || f.type === "multi" ? { ...f, options: optionsOf(f) } : f));

  return (
    <SettingsSection
      id="anamnesis"
      title="Ficha de anamnese"
      description="Desligada, o cadastro do cliente continua como está. Desligar depois não apaga as fichas já preenchidas."
    >
      <form ref={setFormElement} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <input type="hidden" name="enabled" value={enabled ? "true" : "false"} />
        <input type="hidden" name="fields" value={JSON.stringify(payload)} />

        <div className="flex items-start gap-3">
          <Switch checked={enabled} onCheckedChange={setEnabled} label="Usar ficha de anamnese" />
          <div className="flex min-w-0 flex-col">
            <span className="font-semibold">Usar ficha de anamnese</span>
            <span className="text-[0.8125rem] leading-snug text-ink-muted">
              A ficha aparece no cadastro de cada cliente. Dados de saúde são sensíveis: peça só o que precisa, e quem preenche confirma que o cliente autorizou.
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-3" aria-label="Campos da ficha">
          <div className="flex items-center justify-between gap-3">
            <h3 className="m-0 text-base font-semibold">Campos ({fields.length} de {MAX_FIELDS})</h3>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFields(STARTER_FIELDS);
                setOptionsText({});
              }}
            >
              Usar modelo sugerido
            </Button>
          </div>

          {fields.length === 0 ? <p className="m-0 text-sm text-ink-muted">Nenhum campo. Adicione ao menos um para ligar a ficha.</p> : null}

          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {fields.map((f, index) => (
              <li key={f.id} className="flex flex-col gap-3 rounded-field border border-line p-3.5">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`label-${f.id}`}>Pergunta {index + 1}</Label>
                  <Input id={`label-${f.id}`} value={f.label} maxLength={120} onChange={(e) => update(f.id, { label: e.target.value })} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`type-${f.id}`}>Tipo de resposta</Label>
                  <Select
                    id={`type-${f.id}`}
                    value={f.type}
                    onChange={(e) => {
                      const type = e.target.value as FieldType;
                      update(f.id, { type, detail: type === "yesno" ? f.detail : false, alert: type === "yesno" ? f.alert : false });
                    }}
                  >
                    {FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABELS[t]}</option>)}
                  </Select>
                </div>

                {f.type === "choice" || f.type === "multi" ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`opts-${f.id}`}>Opções (uma por linha, de 2 a 12)</Label>
                    <Textarea
                      id={`opts-${f.id}`}
                      rows={4}
                      value={optionsText[f.id] ?? f.options.join("\n")}
                      onChange={(e) => setOptionsText((t) => ({ ...t, [f.id]: e.target.value }))}
                    />
                  </div>
                ) : null}

                <div className="flex flex-col">
                  <label className={CHECK}>
                    <input type="checkbox" className="size-5" checked={f.required} onChange={(e) => update(f.id, { required: e.target.checked })} />
                    Resposta obrigatória
                  </label>
                  {f.type === "yesno" ? (
                    <>
                      <label className={CHECK}>
                        <input type="checkbox" className="size-5" checked={f.detail} onChange={(e) => update(f.id, { detail: e.target.checked })} />
                        Perguntar “Qual?” quando for Sim
                      </label>
                      <label className={CHECK}>
                        <input type="checkbox" className="size-5" checked={f.alert} onChange={(e) => update(f.id, { alert: e.target.checked })} />
                        Destacar na ficha quando for Sim
                      </label>
                    </>
                  ) : null}
                </div>

                <div className="flex gap-2">
                  <Button type="button" variant="outline" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Subir a pergunta ${index + 1}`}>
                    <ArrowUp className="size-4" aria-hidden="true" />
                  </Button>
                  <Button type="button" variant="outline" disabled={index === fields.length - 1} onClick={() => move(index, 1)} aria-label={`Descer a pergunta ${index + 1}`}>
                    <ArrowDown className="size-4" aria-hidden="true" />
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setFields((list) => list.filter((x) => x.id !== f.id))} aria-label={`Remover a pergunta ${index + 1}`} className="ml-auto">
                    <Trash2 className="size-4" aria-hidden="true" /> Remover
                  </Button>
                </div>
              </li>
            ))}
          </ol>

          <Button
            type="button"
            variant="outline"
            disabled={fields.length >= MAX_FIELDS}
            onClick={() =>
              setFields((list) => [...list, { id: newId(), label: "", type: "short", required: false, options: [], detail: false, alert: false }])
            }
            className="self-start"
          >
            <Plus className="size-4" aria-hidden="true" /> Adicionar campo
          </Button>
        </div>
        <FormFooter error={state.error} />
      </form>
    </SettingsSection>
  );
}
