import { describe, expect, it } from "vitest";
import type { AnamnesisAnswer, AnamnesisField } from "@/lib/anamnesis";
import { answerKey, mergeAnswersIntoRecord, mergeTemplates, questionKey } from "@/lib/anamnesis-merge";

const f = (over: Partial<AnamnesisField> & { id: string; label: string }): AnamnesisField => ({
  type: "yesno", required: false, options: [], detail: false, alert: false, ...over,
});
const a = (label: string, value: AnamnesisAnswer["value"], type: AnamnesisAnswer["type"] = "yesno"): AnamnesisAnswer => ({
  id: "x", label, type, value, alert: false,
});

describe("junção de modelos", () => {
  it("une perguntas iguais em uma só", () => {
    const merged = mergeTemplates([
      { fields: [f({ id: "alergias", label: "Tem alguma alergia?" }), f({ id: "obs", label: "Observações", type: "long" })] },
      { fields: [f({ id: "alergias", label: "Tem alguma alergia?" }), f({ id: "gestante", label: "Está grávida?" })] },
    ]);
    expect(merged.map((x) => x.label)).toEqual(["Tem alguma alergia?", "Observações", "Está grávida?"]);
  });

  it("acentos, maiúsculas e espaços não criam perguntas duplicadas", () => {
    const merged = mergeTemplates([
      { fields: [f({ id: "a", label: "Tem alergia?" })] },
      { fields: [f({ id: "b", label: "  tem ALERGIA? " })] },
      { fields: [f({ id: "c", label: "Está grávida?" })] },
      { fields: [f({ id: "d", label: "esta gravida?" })] },
    ]);
    expect(merged).toHaveLength(2);
  });

  it("perguntas de mesmo texto com opções diferentes continuam duas", () => {
    const merged = mergeTemplates([
      { fields: [f({ id: "pele", label: "Tipo de pele", type: "choice", options: ["Seca", "Oleosa"] })] },
      { fields: [f({ id: "pele", label: "Tipo de pele", type: "choice", options: ["Seca", "Mista"] })] },
    ]);
    expect(merged).toHaveLength(2);
    expect(new Set(merged.map((x) => x.id)).size).toBe(2);
  });

  it("opções em ordem diferente contam como a mesma pergunta", () => {
    expect(questionKey(f({ id: "a", label: "Cor", type: "multi", options: ["A", "B"] }))).toBe(
      questionKey(f({ id: "b", label: "Cor", type: "multi", options: ["B", "A"] })),
    );
  });

  it("mesmo texto com tipo diferente são perguntas diferentes", () => {
    expect(questionKey(f({ id: "a", label: "Observações", type: "short" }))).not.toBe(
      questionKey(f({ id: "a", label: "Observações", type: "long" })),
    );
  });

  it("obrigatória se qualquer modelo exigir", () => {
    const merged = mergeTemplates([
      { fields: [f({ id: "alergias", label: "Tem alergia?" })] },
      { fields: [f({ id: "alergias", label: "Tem alergia?", required: true, alert: true, detail: true })] },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ required: true, alert: true, detail: true });
  });

  it("ids em colisão ganham sufixo e continuam únicos; ids antigos não mudam quando não há colisão", () => {
    const merged = mergeTemplates([
      { fields: [f({ id: "x", label: "Pergunta 1" })] },
      { fields: [f({ id: "x", label: "Pergunta 2" }), f({ id: "y", label: "Pergunta 3" })] },
      { fields: [f({ id: "x", label: "Pergunta 4" })] },
    ]);
    expect(merged.map((m) => m.id)).toEqual(["x", "x_2", "y", "x_3"]);
  });

  it("ordem estável pela ordem dos modelos", () => {
    const t1 = { fields: [f({ id: "a", label: "A" }), f({ id: "b", label: "B" })] };
    const t2 = { fields: [f({ id: "c", label: "C" })] };
    expect(mergeTemplates([t1, t2]).map((x) => x.label)).toEqual(["A", "B", "C"]);
    expect(mergeTemplates([t2, t1]).map((x) => x.label)).toEqual(["C", "A", "B"]);
  });

  it("sem modelos devolve lista vazia", () => {
    expect(mergeTemplates([])).toEqual([]);
  });
});

describe("respostas na ficha do cliente", () => {
  it("a nova resposta substitui a da mesma pergunta e mantém as outras", () => {
    const merged = mergeAnswersIntoRecord(
      [a("Tem alergia?", "no"), a("Observações", "antigo", "long")],
      [a("tem alergia?", "yes"), a("Está grávida?", "no")],
    );
    expect(merged.map((x) => [x.label, x.value])).toEqual([
      ["tem alergia?", "yes"],
      ["Observações", "antigo"],
      ["Está grávida?", "no"],
    ]);
  });

  it("answerKey ignora acento e caixa, mas não o tipo", () => {
    expect(answerKey({ label: "Está grávida?", type: "yesno" })).toBe(answerKey({ label: "esta GRAVIDA?", type: "yesno" }));
    expect(answerKey({ label: "Obs", type: "short" })).not.toBe(answerKey({ label: "Obs", type: "long" }));
  });
});
