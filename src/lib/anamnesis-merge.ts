/**
 * Junção de modelos de ficha e de respostas. Puro (sem banco): o agendamento público junta as perguntas dos
 * serviços escolhidos e a ficha do cliente junta respostas novas às antigas.
 */
import type { AnamnesisAnswer, AnamnesisField, FieldType } from "./anamnesis";

/** Texto sem acento, minúsculo e com espaços normalizados. */
const normalize = (value: string): string =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Duas perguntas são a mesma quando têm o mesmo texto, tipo e opções (em qualquer ordem). */
export function questionKey(field: Pick<AnamnesisField, "label" | "type" | "options">): string {
  const options = [...field.options].map(normalize).sort();
  return `${field.type}|${normalize(field.label)}|${options.join("\u001f")}`;
}

/** Chave da resposta na ficha do cliente: texto e tipo (as opções podem mudar de modelo para modelo). */
export function answerKey(answer: { label: string; type: FieldType }): string {
  return `${answer.type}|${normalize(answer.label)}`;
}

/**
 * Junta os campos dos modelos, na ordem dos modelos e dos campos. Pergunta igual vira uma só (obrigatória,
 * destaque e detalhe valem se qualquer modelo pedir). Id repetido de perguntas diferentes ganha sufixo.
 */
export function mergeTemplates(templates: Array<{ fields: AnamnesisField[] }>): AnamnesisField[] {
  const byKey = new Map<string, AnamnesisField>();
  const usedIds = new Set<string>();
  const merged: AnamnesisField[] = [];
  for (const template of templates) {
    for (const field of template.fields) {
      const key = questionKey(field);
      const existing = byKey.get(key);
      if (existing) {
        existing.required ||= field.required;
        existing.alert ||= field.alert;
        existing.detail ||= field.detail;
        continue;
      }
      let id = field.id;
      for (let n = 2; usedIds.has(id); n++) id = `${field.id}_${n}`;
      usedIds.add(id);
      const copy = { ...field, id, options: [...field.options] };
      byKey.set(key, copy);
      merged.push(copy);
    }
  }
  return merged;
}

/** Junta respostas novas à ficha existente: a nova substitui a da mesma pergunta; as demais ficam. */
export function mergeAnswersIntoRecord(existing: AnamnesisAnswer[], incoming: AnamnesisAnswer[]): AnamnesisAnswer[] {
  const replacements = new Map(incoming.map((answer) => [answerKey(answer), answer]));
  const used = new Set<string>();
  const result = existing.map((answer) => {
    const key = answerKey(answer);
    const replacement = replacements.get(key);
    if (!replacement) return answer;
    used.add(key);
    return replacement;
  });
  for (const [key, answer] of replacements) if (!used.has(key)) result.push(answer);
  return result;
}
