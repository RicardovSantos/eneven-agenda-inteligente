"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  MAX_FIELDS,
  STARTER_FIELDS,
  type AnamnesisField,
  type FieldType,
} from "@/lib/anamnesis";

const newId = () => `campo_${Math.random().toString(36).slice(2, 10)}`;
const CHECK = "flex min-h-11 cursor-pointer items-center gap-2 text-sm";

const parseOptions = (text: string) => text.split("\n").map((o) => o.trim()).filter((o) => o !== "");

/**
 * Editor das perguntas de um modelo de ficha. As opções ficam como texto (uma por linha) enquanto
 * se digita, para o cursor não pular; quem usa o editor sempre recebe as opções já separadas.
 * `idPrefix` evita ids repetidos quando há mais de um editor aberto.
 */
export function AnamnesisFieldsEditor({
  fields,
  onChange,
  idPrefix = "",
}: {
  fields: AnamnesisField[];
  onChange: (fields: AnamnesisField[]) => void;
  idPrefix?: string;
}) {
  const [optionsText, setOptionsText] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.id, f.options.join("\n")])),
  );

  const update = (id: string, patch: Partial<AnamnesisField>) =>
    onChange(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3" aria-label="Perguntas do modelo">
      <div className="flex items-center justify-between gap-3">
        <h3 className="m-0 text-base font-semibold">Perguntas ({fields.length} de {MAX_FIELDS})</h3>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            onChange(STARTER_FIELDS);
            setOptionsText(Object.fromEntries(STARTER_FIELDS.map((f) => [f.id, f.options.join("\n")])));
          }}
        >
          Usar perguntas sugeridas
        </Button>
      </div>

      {fields.length === 0 ? <p className="m-0 text-sm text-ink-muted">Nenhuma pergunta. Adicione ao menos uma para salvar o modelo.</p> : null}

      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {fields.map((f, index) => (
          <li key={f.id} className="flex flex-col gap-3 rounded-field border border-line p-3.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}label-${f.id}`}>Pergunta {index + 1}</Label>
              <Input id={`${idPrefix}label-${f.id}`} value={f.label} maxLength={120} onChange={(e) => update(f.id, { label: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}type-${f.id}`}>Tipo de resposta</Label>
              <Select
                id={`${idPrefix}type-${f.id}`}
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
                <Label htmlFor={`${idPrefix}opts-${f.id}`}>Opções (uma por linha, de 2 a 12)</Label>
                <Textarea
                  id={`${idPrefix}opts-${f.id}`}
                  rows={4}
                  value={optionsText[f.id] ?? f.options.join("\n")}
                  onChange={(e) => {
                    setOptionsText((t) => ({ ...t, [f.id]: e.target.value }));
                    update(f.id, { options: parseOptions(e.target.value) });
                  }}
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
              <Button type="button" variant="outline" onClick={() => onChange(fields.filter((x) => x.id !== f.id))} aria-label={`Remover a pergunta ${index + 1}`} className="ml-auto">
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
        onClick={() => onChange([...fields, { id: newId(), label: "", type: "short", required: false, options: [], detail: false, alert: false }])}
        className="self-start"
      >
        <Plus className="size-4" aria-hidden="true" /> Adicionar pergunta
      </Button>
    </div>
  );
}
