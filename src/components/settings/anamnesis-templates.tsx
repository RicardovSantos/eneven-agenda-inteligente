"use client";

import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import {
  deleteTemplateAction,
  saveTemplateAction,
  setAnamnesisEnabledAction,
} from "@/app/painel/configuracoes/anamnese/actions";
import { ConfirmDialog } from "@/components/catalog/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { STARTER_FIELDS, type AnamnesisField } from "@/lib/anamnesis";
import { AnamnesisFieldsEditor } from "./anamnesis-fields-editor";
import { SettingsSection } from "./settings-section";

export type TemplateItem = {
  id: string;
  name: string;
  fields: AnamnesisField[];
  usedBy: Array<{ id: string; name: string }>;
};

const MAX_TEMPLATES = 10;
const NAME_MAX = 60;

type Draft = { id: string | null; name: string; fields: AnamnesisField[] };

/** Liga/desliga o módulo e gerencia os modelos de ficha (cada serviço escolhe o seu na tela de Serviços). */
export function AnamnesisTemplates({ enabled: initialEnabled, templates }: { enabled: boolean; templates: TemplateItem[] }) {
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<TemplateItem | null>(null);

  const toggle = (next: boolean) =>
    startTransition(async () => {
      const result = await setAnamnesisEnabledAction(next);
      if (result.ok) {
        setEnabled(next);
        show(result.message, "success");
      } else {
        show(result.error, "error");
      }
    });

  const save = () => {
    if (!draft) return;
    startTransition(async () => {
      setError(null);
      const result = await saveTemplateAction({ id: draft.id ?? undefined, name: draft.name, fields: draft.fields });
      if (result.ok) {
        show(result.message, "success");
        setDraft(null);
      } else {
        setError(result.error);
      }
    });
  };

  const remove = () => {
    const target = toDelete;
    if (!target) return;
    startTransition(async () => {
      const result = await deleteTemplateAction(target.id);
      show(result.ok ? result.message : result.error, result.ok ? "success" : "error");
      setToDelete(null);
    });
  };

  const draftValid = draft !== null && draft.name.trim().length > 0 && draft.fields.length > 0 && draft.fields.every((f) => f.label.trim() !== "");

  return (
    <>
      <SettingsSection
        id="anamnesis"
        title="Ficha de anamnese"
        description="Desligada, nada muda no agendamento nem no cadastro do cliente. Desligar depois não apaga os modelos nem as fichas já preenchidas."
      >
        <div className="flex items-start gap-3">
          <Switch checked={enabled} onCheckedChange={toggle} disabled={pending} label="Usar ficha de anamnese" />
          <div className="flex min-w-0 flex-col">
            <span className="font-semibold">Usar ficha de anamnese</span>
            <span className="text-[0.8125rem] leading-snug text-ink-muted">
              Você cria modelos de ficha e escolhe, em cada serviço, qual modelo o cliente preenche ao agendar. Dados de saúde são sensíveis: peça só o que precisa.
            </span>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        id="modelos"
        title="Modelos de ficha"
        description="Ex.: “Estética facial”, “Depilação”. Serviço sem modelo (como manicure) não pede ficha. Se o cliente marcar vários serviços, as perguntas aparecem juntas, sem repetir."
      >
        {templates.length === 0 && draft === null ? (
          <div className="flex flex-col gap-3 rounded-field border border-dashed border-line p-4">
            <p className="m-0 text-sm text-ink-muted">Nenhum modelo ainda. Comece com as perguntas sugeridas ou monte do zero.</p>
            <Button
              type="button"
              className="w-fit"
              onClick={() => setDraft({ id: null, name: "", fields: STARTER_FIELDS })}
            >
              <Plus className="size-4" aria-hidden="true" /> Criar o primeiro modelo
            </Button>
          </div>
        ) : null}

        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {templates.map((t) => (
            <li key={t.id} className="flex flex-col gap-3 rounded-field border border-line p-4">
              {draft?.id === t.id ? null : (
                <>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold">{t.name}</span>
                    <span className="text-[0.8125rem] text-ink-muted">
                      {t.fields.length} {t.fields.length === 1 ? "pergunta" : "perguntas"}
                      {" · "}
                      {t.usedBy.length === 0 ? "nenhum serviço usa" : `usado em: ${t.usedBy.map((s) => s.name).join(", ")}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <Button type="button" variant="outline" disabled={pending} onClick={() => { setError(null); setDraft({ id: t.id, name: t.name, fields: t.fields }); }} aria-label={`Editar o modelo ${t.name}`}>
                      Editar
                    </Button>
                    <Button type="button" variant="outline" disabled={pending} onClick={() => setToDelete(t)} aria-label={`Excluir o modelo ${t.name}`} className="text-[#C2410C] dark:text-danger">
                      Excluir
                    </Button>
                  </div>
                </>
              )}
              {draft?.id === t.id ? (
                <DraftEditor draft={draft} setDraft={setDraft} error={error} pending={pending} valid={draftValid} onSave={save} onCancel={() => { setDraft(null); setError(null); }} />
              ) : null}
            </li>
          ))}
        </ul>

        {draft && draft.id === null && templates.length > 0 ? (
          <div className="flex flex-col gap-3 rounded-field border border-line p-4">
            <DraftEditor draft={draft} setDraft={setDraft} error={error} pending={pending} valid={draftValid} onSave={save} onCancel={() => { setDraft(null); setError(null); }} />
          </div>
        ) : null}
        {draft && draft.id === null && templates.length === 0 ? (
          <div className="flex flex-col gap-3 rounded-field border border-line p-4">
            <DraftEditor draft={draft} setDraft={setDraft} error={error} pending={pending} valid={draftValid} onSave={save} onCancel={() => { setDraft(null); setError(null); }} />
          </div>
        ) : null}

        {templates.length > 0 && draft === null ? (
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            disabled={pending || templates.length >= MAX_TEMPLATES}
            onClick={() => { setError(null); setDraft({ id: null, name: "", fields: [] }); }}
          >
            <Plus className="size-4" aria-hidden="true" /> Novo modelo
          </Button>
        ) : null}
        {templates.length >= MAX_TEMPLATES ? (
          <p className="m-0 text-[0.8125rem] text-ink-muted">Limite de {MAX_TEMPLATES} modelos. Exclua um que não usa mais para criar outro.</p>
        ) : null}
      </SettingsSection>

      <ConfirmDialog
        open={toDelete !== null}
        titleId="excluir-modelo-titulo"
        title="Excluir este modelo?"
        confirmLabel="Excluir"
        pending={pending}
        confirmDisabled={(toDelete?.usedBy.length ?? 0) > 0}
        onCancel={() => setToDelete(null)}
        onConfirm={remove}
      >
        {toDelete && toDelete.usedBy.length > 0
          ? `O modelo “${toDelete.name}” está em uso por: ${toDelete.usedBy.map((s) => s.name).join(", ")}. Troque o modelo desses serviços antes de excluir.`
          : `O modelo “${toDelete?.name ?? ""}” será excluído. As fichas que clientes já preencheram continuam guardadas.`}
      </ConfirmDialog>
    </>
  );
}

function DraftEditor({
  draft,
  setDraft,
  error,
  pending,
  valid,
  onSave,
  onCancel,
}: {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  error: string | null;
  pending: boolean;
  valid: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const prefix = `${draft.id ?? "novo"}-`;
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onSave();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${prefix}nome`}>Nome do modelo</Label>
        <Input
          id={`${prefix}nome`}
          value={draft.name}
          maxLength={NAME_MAX}
          placeholder="Ex.: Estética facial"
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </div>
      <AnamnesisFieldsEditor fields={draft.fields} idPrefix={prefix} onChange={(fields) => setDraft({ ...draft, fields })} />
      {error ? <p role="alert" className="m-0 rounded-field bg-danger-soft p-3 text-sm text-[#9A3412] dark:text-[#fb923c]">{error}</p> : null}
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" disabled={pending || !valid}>Salvar modelo</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>Cancelar</Button>
      </div>
    </form>
  );
}
