import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { anamnesisRecords, bookings, customers, professionals, users } from "@/db/schema";
import type { Db } from "@/db/types";
import {
  AnamnesisError,
  LIMITS,
  MAX_FIELDS,
  STARTER_FIELDS,
  parseFields,
  validateAnswers,
  type AnamnesisField,
} from "@/lib/anamnesis";
import type { PanelActor } from "@/server/agenda/panel-ops";
import { deleteAnamnesis, getAnamnesis, getAnamnesisConfig, saveAnamnesis, saveAnamnesisConfig } from "@/server/anamnesis";
import { bookingValues } from "../helpers/agenda-fixtures";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";
import { createTestDb } from "../helpers/test-db";

const field = (over: Partial<AnamnesisField> & { id: string }): AnamnesisField => ({
  label: "Pergunta",
  type: "short",
  required: false,
  options: [],
  detail: false,
  alert: false,
  ...over,
});

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof AnamnesisError ? e.code : `outro: ${String(e)}`;
  }
  return "ok";
};

describe("modelo da ficha (parseFields)", () => {
  it("aceita o modelo sugerido e normaliza campos que não valem para o tipo", () => {
    expect(parseFields(STARTER_FIELDS)).toHaveLength(STARTER_FIELDS.length);
    const [f] = parseFields([{ id: "a", label: "  Algo  ", type: "short", detail: true, alert: true, options: ["x"] }]);
    expect(f).toMatchObject({ label: "Algo", detail: false, alert: false, options: [], required: false });
  });

  it("recusa modelo inválido", () => {
    const bad: unknown[] = [
      "texto",
      [{ id: "A B", label: "x", type: "short" }],
      [{ id: "a", label: "", type: "short" }],
      [{ id: "a", label: "x".repeat(LIMITS.label + 1), type: "short" }],
      [{ id: "a", label: "x", type: "arquivo" }],
      [{ id: "a", label: "x", type: "short" }, { id: "a", label: "y", type: "short" }],
      [{ id: "a", label: "x", type: "choice", options: ["só uma"] }],
      [{ id: "a", label: "x", type: "choice", options: ["a", "a"] }],
      [{ id: "a", label: "x", type: "multi", options: Array.from({ length: 13 }, (_, i) => `o${i}`) }],
      Array.from({ length: MAX_FIELDS + 1 }, (_, i) => ({ id: `c${i}`, label: "x", type: "short" })),
    ];
    for (const input of bad) expect(() => parseFields(input)).toThrow(AnamnesisError);
  });
});

describe("respostas (validateAnswers)", () => {
  const fields = parseFields([
    { id: "nome", label: "Como conheceu?", type: "short", required: true },
    { id: "obs", label: "Obs", type: "long" },
    { id: "alergia", label: "Alergia?", type: "yesno", detail: true, alert: true },
    { id: "pele", label: "Pele", type: "choice", options: ["Seca", "Oleosa"] },
    { id: "areas", label: "Áreas", type: "multi", options: ["Rosto", "Mãos", "Pés"] },
  ]);

  it("guarda o rótulo, marca o alerta e mantém a ordem do modelo", () => {
    const out = validateAnswers(fields, {
      areas: ["Pés", "Rosto"],
      alergia: { value: "yes", detail: "  Látex " },
      nome: " Indicação ",
      pele: "Seca",
    });
    expect(out.map((a) => a.id)).toEqual(["nome", "alergia", "pele", "areas"]);
    expect(out[0]).toMatchObject({ label: "Como conheceu?", value: "Indicação" });
    expect(out[1]).toMatchObject({ value: "yes", detail: "Látex", alert: true });
    expect(out[3].value).toEqual(["Rosto", "Pés"]);
  });

  it("'Não' descarta o detalhe e não alerta; opcional em branco não entra", () => {
    const out = validateAnswers(fields, { nome: "x", alergia: { value: "no", detail: "ignorado" }, obs: "   " });
    expect(out.find((a) => a.id === "alergia")).toMatchObject({ value: "no", alert: false });
    expect(out.find((a) => a.id === "alergia")?.detail).toBeUndefined();
    expect(out.find((a) => a.id === "obs")).toBeUndefined();
  });

  it("aponta o campo com erro: obrigatório, opção inválida, tamanho, tipos errados", () => {
    const run = (input: unknown) => {
      try {
        validateAnswers(fields, input);
      } catch (e) {
        return (e as AnamnesisError).fieldErrors ?? {};
      }
      return {};
    };
    expect(Object.keys(run({}))).toEqual(["nome"]);
    expect(run({ nome: "x", pele: "Mista" })).toHaveProperty("pele");
    expect(run({ nome: "x", areas: ["Rosto", "Cabeça"] })).toHaveProperty("areas");
    expect(run({ nome: "x", areas: ["Rosto", "Rosto"] })).toHaveProperty("areas");
    expect(run({ nome: "x".repeat(LIMITS.short + 1) })).toHaveProperty("nome");
    expect(run({ nome: "x", obs: "y".repeat(LIMITS.long + 1) })).toHaveProperty("obs");
    expect(run({ nome: "x", alergia: { value: "talvez" } })).toHaveProperty("alergia");
    expect(run({ nome: "x", alergia: { value: "yes", detail: "d".repeat(LIMITS.detail + 1) } })).toHaveProperty("alergia");
    expect(run({ nome: 5 })).toHaveProperty("nome");
    expect(run({ nome: "x", pele: ["Seca"] })).toHaveProperty("pele");
  });

  it("ignora respostas de campos que não existem no modelo", () => {
    const out = validateAnswers(fields, { nome: "x", invasor: "<script>" });
    expect(JSON.stringify(out)).not.toContain("invasor");
  });
});

describe("ficha no banco", () => {
  let db: Db;
  let a: PublicSeed;
  let b: PublicSeed;
  let owner: PanelActor;
  let reception: PanelActor;
  let customerId: string;

  beforeEach(async () => {
    db = await createTestDb();
    a = await seedBookable(db);
    b = await seedBookable(db);
    owner = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" };
    reception = { ...owner, role: "reception" };
    const [c] = await db.insert(customers).values({ tenantId: a.tenantId, name: "Marina", phone: "11911112222" }).returning();
    customerId = c.id;
    await saveAnamnesisConfig(db, owner, { enabled: true, fields: STARTER_FIELDS });
  });

  const answers = { alergias: { value: "yes", detail: "Látex" }, gestante: { value: "no" } };

  it("padrão: desligado e sem campos", async () => {
    expect(await getAnamnesisConfig(db, b.tenantId)).toEqual({ enabled: false, fields: [] });
  });

  it("só o proprietário configura; ligar exige campo; desligar mantém o modelo", async () => {
    expect(await code(saveAnamnesisConfig(db, reception, { enabled: true, fields: STARTER_FIELDS }))).toBe("forbidden");
    expect(await code(saveAnamnesisConfig(db, owner, { enabled: true, fields: [] }))).toBe("validation");
    await saveAnamnesisConfig(db, owner, { enabled: false, fields: STARTER_FIELDS });
    const config = await getAnamnesisConfig(db, a.tenantId);
    expect(config.enabled).toBe(false);
    expect(config.fields).toHaveLength(STARTER_FIELDS.length);
  });

  it("primeira ficha exige consentimento; depois edita sem pedir de novo e guarda quem preencheu", async () => {
    expect(await code(saveAnamnesis(db, reception, customerId, { answers, consent: false }))).toBe("validation");
    expect((await getAnamnesis(db, owner, customerId)).record).toBeNull();

    await saveAnamnesis(db, reception, customerId, { answers, consent: true });
    const first = await getAnamnesis(db, owner, customerId);
    expect(first.record?.answers.find((x) => x.id === "alergias")).toMatchObject({ value: "yes", detail: "Látex", alert: true });
    const consentAt = first.record!.consentAt;

    await saveAnamnesis(db, owner, customerId, { answers: { alergias: { value: "no" } }, consent: false });
    const second = await getAnamnesis(db, owner, customerId);
    expect(second.record?.answers).toHaveLength(1);
    expect(second.record?.consentAt).toEqual(consentAt);
    expect(await db.select().from(anamnesisRecords)).toHaveLength(1);
  });

  it("guarda o rótulo da época: mudar o modelo não altera a ficha antiga", async () => {
    await saveAnamnesis(db, owner, customerId, { answers, consent: true });
    await saveAnamnesisConfig(db, owner, {
      enabled: true,
      fields: STARTER_FIELDS.map((f) => (f.id === "alergias" ? { ...f, label: "Alergias (novo texto)" } : f)),
    });
    const { record, fields } = await getAnamnesis(db, owner, customerId);
    expect(record?.answers.find((x) => x.id === "alergias")?.label).toBe("Tem alguma alergia?");
    expect(fields.find((f) => f.id === "alergias")?.label).toBe("Alergias (novo texto)");
  });

  it("valida contra o modelo atual (campo obrigatório novo bloqueia salvar)", async () => {
    await saveAnamnesisConfig(db, owner, { enabled: true, fields: [...STARTER_FIELDS, field({ id: "origem", label: "Origem", required: true })] });
    expect(await code(saveAnamnesis(db, owner, customerId, { answers, consent: true }))).toBe("validation");
    await saveAnamnesis(db, owner, customerId, { answers: { ...answers, origem: "Instagram" }, consent: true });
  });

  it("módulo desligado: não lê, não grava e não apaga (a ficha fica guardada)", async () => {
    await saveAnamnesis(db, owner, customerId, { answers, consent: true });
    await saveAnamnesisConfig(db, owner, { enabled: false, fields: STARTER_FIELDS });
    expect(await code(getAnamnesis(db, owner, customerId))).toBe("disabled");
    expect(await code(saveAnamnesis(db, owner, customerId, { answers, consent: true }))).toBe("disabled");
    expect(await code(deleteAnamnesis(db, owner, customerId))).toBe("disabled");
    expect(await db.select().from(anamnesisRecords)).toHaveLength(1);
  });

  it("só o proprietário apaga a ficha", async () => {
    await saveAnamnesis(db, owner, customerId, { answers, consent: true });
    expect(await code(deleteAnamnesis(db, reception, customerId))).toBe("forbidden");
    await deleteAnamnesis(db, owner, customerId);
    expect((await getAnamnesis(db, owner, customerId)).record).toBeNull();
  });

  it("profissional só acessa clientes que já atendeu", async () => {
    const [staffUser] = await db.insert(users).values({ name: "Profissional", email: "pro-anamnese@example.com" }).returning();
    await db.update(professionals).set({ userId: staffUser.id }).where(eq(professionals.id, a.proIds[0]));
    const staff: PanelActor = { tenantId: a.tenantId, userId: staffUser.id, role: "staff" };
    expect(await code(getAnamnesis(db, staff, customerId))).toBe("not_found");

    await db.insert(bookings).values(bookingValues(a.tenantId, a.proIds[0], customerId));
    await saveAnamnesis(db, staff, customerId, { answers, consent: true });
    expect((await getAnamnesis(db, staff, customerId)).record).not.toBeNull();
    expect(await code(deleteAnamnesis(db, staff, customerId))).toBe("forbidden");
  });

  it("isola os estabelecimentos", async () => {
    await saveAnamnesis(db, owner, customerId, { answers, consent: true });
    const other: PanelActor = { tenantId: b.tenantId, userId: b.ownerId, role: "owner" };
    await saveAnamnesisConfig(db, other, { enabled: true, fields: STARTER_FIELDS });
    expect(await code(getAnamnesis(db, other, customerId))).toBe("not_found");
    expect(await code(saveAnamnesis(db, other, customerId, { answers, consent: true }))).toBe("not_found");
    expect((await getAnamnesisConfig(db, b.tenantId)).fields).toHaveLength(STARTER_FIELDS.length);
  });

  it("apagar o cliente apaga a ficha", async () => {
    await saveAnamnesis(db, owner, customerId, { answers, consent: true });
    await db.delete(customers).where(eq(customers.id, customerId));
    expect(await db.select().from(anamnesisRecords)).toHaveLength(0);
  });
});
