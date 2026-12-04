/**
 * Ficha de anamnese: tipos, modelo sugerido e validação. Puro (sem banco), usado pelo servidor e pelas telas.
 * Dado de saúde: os limites abaixo valem no servidor, nunca só na tela.
 */

export const FIELD_TYPES = ["short", "long", "yesno", "choice", "multi"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  short: "Resposta curta",
  long: "Resposta longa",
  yesno: "Sim ou não",
  choice: "Escolher uma opção",
  multi: "Escolher várias opções",
};

export const MAX_FIELDS = 30;
export const MAX_OPTIONS = 12;
export const MIN_OPTIONS = 2;
export const LIMITS = { label: 120, option: 60, short: 200, long: 2000, detail: 300 } as const;

export type AnamnesisField = {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** Só `choice` e `multi`. */
  options: string[];
  /** Só `yesno`: pergunta "Qual?" quando a resposta é Sim. */
  detail: boolean;
  /** Só `yesno`: destaca a ficha do cliente quando a resposta é Sim. */
  alert: boolean;
};

/** Resposta guardada com o rótulo da época (mudar o modelo depois não altera fichas antigas). */
export type AnamnesisAnswer = {
  id: string;
  label: string;
  type: FieldType;
  /** `yesno`: "yes" | "no"; `multi`: lista; demais: texto. */
  value: string | string[];
  detail?: string;
  alert: boolean;
};

export class AnamnesisError extends Error {
  readonly code: "forbidden" | "disabled" | "validation" | "not_found";
  readonly fieldErrors?: Record<string, string>;
  constructor(code: AnamnesisError["code"], message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "AnamnesisError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

const ID = /^[a-z0-9_]{1,40}$/;

const base = (id: string, label: string, over: Partial<AnamnesisField> = {}): AnamnesisField => ({
  id,
  label,
  type: "yesno",
  required: false,
  options: [],
  detail: false,
  alert: false,
  ...over,
});

/** Modelo sugerido: o proprietário parte daqui e remove, troca ou acrescenta campos. */
export const STARTER_FIELDS: AnamnesisField[] = [
  base("alergias", "Tem alguma alergia?", { detail: true, alert: true }),
  base("medicamentos", "Usa algum medicamento?", { detail: true, alert: true }),
  base("gestante", "Está grávida ou amamentando?", { alert: true }),
  base("condicoes", "Tem alguma condição de saúde (diabetes, pressão alta, problema de coagulação...)?", { detail: true, alert: true }),
  base("cirurgias", "Fez alguma cirurgia recentemente?", { detail: true }),
  base("observacoes", "Observações", { type: "long" }),
];

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Valida e normaliza o modelo vindo da tela. */
export function parseFields(input: unknown): AnamnesisField[] {
  if (!Array.isArray(input)) throw new AnamnesisError("validation", "Modelo da ficha inválido.");
  if (input.length > MAX_FIELDS) throw new AnamnesisError("validation", `A ficha pode ter até ${MAX_FIELDS} campos.`);
  const seen = new Set<string>();
  return input.map((raw, index) => {
    const n = index + 1;
    const f = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const id = typeof f.id === "string" ? f.id : "";
    if (!ID.test(id) || seen.has(id)) throw new AnamnesisError("validation", `Campo ${n}: identificador inválido.`);
    seen.add(id);
    const label = text(f.label);
    if (label === "" || label.length > LIMITS.label) {
      throw new AnamnesisError("validation", `Campo ${n}: escreva a pergunta (até ${LIMITS.label} caracteres).`);
    }
    const type = FIELD_TYPES.find((t) => t === f.type);
    if (!type) throw new AnamnesisError("validation", `Campo ${n}: tipo inválido.`);
    let options: string[] = [];
    if (type === "choice" || type === "multi") {
      options = (Array.isArray(f.options) ? f.options : []).map(text).filter((o) => o !== "");
      if (new Set(options).size !== options.length) throw new AnamnesisError("validation", `Campo ${n}: há opções repetidas.`);
      if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS || options.some((o) => o.length > LIMITS.option)) {
        throw new AnamnesisError("validation", `Campo ${n}: informe de ${MIN_OPTIONS} a ${MAX_OPTIONS} opções (até ${LIMITS.option} caracteres cada).`);
      }
    }
    return {
      id,
      label,
      type,
      required: f.required === true,
      options,
      detail: type === "yesno" && f.detail === true,
      alert: type === "yesno" && f.alert === true,
    };
  });
}

/** Lê o modelo guardado sem derrubar a tela se algo estiver fora do padrão. */
export function safeFields(stored: unknown): AnamnesisField[] {
  try {
    return parseFields(stored);
  } catch {
    return [];
  }
}

const isEmpty = (field: AnamnesisField, v: unknown): boolean => {
  if (v === undefined || v === null) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  if (field.type === "yesno" && typeof v === "object") {
    const value = (v as { value?: unknown }).value;
    return value === undefined || value === null || value === "";
  }
  return false;
};

/**
 * Valida as respostas contra o modelo atual e devolve a ficha na ordem dos campos.
 * Campos opcionais em branco não entram. Erros vêm por campo (`fieldErrors[id]`).
 */
export function validateAnswers(fields: AnamnesisField[], input: unknown): AnamnesisAnswer[] {
  const raw = (typeof input === "object" && input !== null && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const answers: AnamnesisAnswer[] = [];

  for (const field of fields) {
    const v = raw[field.id];
    if (isEmpty(field, v)) {
      if (field.required) errors[field.id] = "Resposta obrigatória.";
      continue;
    }
    const answer: AnamnesisAnswer = { id: field.id, label: field.label, type: field.type, value: "", alert: false };
    if (field.type === "short" || field.type === "long") {
      if (typeof v !== "string") {
        errors[field.id] = "Resposta inválida.";
        continue;
      }
      const s = v.trim();
      const max = field.type === "short" ? LIMITS.short : LIMITS.long;
      if (s.length > max) {
        errors[field.id] = `Use no máximo ${max} caracteres.`;
        continue;
      }
      answer.value = s;
    } else if (field.type === "choice") {
      if (typeof v !== "string" || !field.options.includes(v)) {
        errors[field.id] = "Escolha uma das opções.";
        continue;
      }
      answer.value = v;
    } else if (field.type === "multi") {
      const list = Array.isArray(v) ? (v as unknown[]) : null;
      if (!list || !list.every((o): o is string => typeof o === "string" && field.options.includes(o)) || new Set(list).size !== list.length) {
        errors[field.id] = "Escolha entre as opções.";
        continue;
      }
      answer.value = field.options.filter((o) => list.includes(o));
    } else {
      const y = (typeof v === "object" && !Array.isArray(v) ? v : {}) as { value?: unknown; detail?: unknown };
      if (y.value !== "yes" && y.value !== "no") {
        errors[field.id] = "Responda sim ou não.";
        continue;
      }
      answer.value = y.value;
      answer.alert = field.alert && y.value === "yes";
      if (field.detail && y.value === "yes") {
        const d = text(y.detail);
        if (d.length > LIMITS.detail) {
          errors[field.id] = `Use no máximo ${LIMITS.detail} caracteres no detalhe.`;
          continue;
        }
        if (d !== "") answer.detail = d;
      }
    }
    answers.push(answer);
  }

  if (Object.keys(errors).length > 0) throw new AnamnesisError("validation", "Confira os campos da ficha.", errors);
  return answers;
}
