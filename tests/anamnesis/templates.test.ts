import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { anamnesisRecords, anamnesisTemplates, customers, services } from "@/db/schema";
import type { Db } from "@/db/types";
import { STARTER_FIELDS, type AnamnesisField } from "@/lib/anamnesis";
import type { PanelActor } from "@/server/agenda/panel-ops";
import { AnamnesisError, getAnamnesis, getAnamnesisConfig, saveAnamnesis, saveAnamnesisConfig, setAnamnesisEnabled } from "@/server/anamnesis";
import { deleteTemplate, listTemplates, MAX_TEMPLATES, saveTemplate } from "@/server/anamnesis/templates";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";
import { createTestDb } from "../helpers/test-db";

const field = (over: Partial<AnamnesisField> & { id: string; label: string }): AnamnesisField => ({
  type: "yesno", required: false, options: [], detail: false, alert: false, ...over,
});
const code = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return e instanceof AnamnesisError ? e.code : `outro: ${String(e)}`; }
  return "ok";
};

describe("modelos de ficha com nome", () => {
  let db: Db;
  let a: PublicSeed;
  let b: PublicSeed;
  let owner: PanelActor;
  let reception: PanelActor;

  beforeEach(async () => {
    db = await createTestDb();
    a = await seedBookable(db);
    b = await seedBookable(db);
    owner = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" };
    reception = { ...owner, role: "reception" };
  });

  it("só o proprietário cria, edita e exclui", async () => {
    expect(await code(saveTemplate(db, reception, { name: "Estética", fields: STARTER_FIELDS }))).toBe("forbidden");
    const { id } = await saveTemplate(db, owner, { name: "Estética", fields: STARTER_FIELDS });
    expect(await code(deleteTemplate(db, reception, id))).toBe("forbidden");
    await deleteTemplate(db, owner, id);
    expect(await listTemplates(db, a.tenantId)).toHaveLength(0);
  });

  it("valida nome e perguntas; nome repetido (sem diferenciar maiúsculas) é recusado", async () => {
    expect(await code(saveTemplate(db, owner, { name: "   ", fields: STARTER_FIELDS }))).toBe("validation");
    expect(await code(saveTemplate(db, owner, { name: "x".repeat(61), fields: STARTER_FIELDS }))).toBe("validation");
    expect(await code(saveTemplate(db, owner, { name: "Facial", fields: "lixo" }))).toBe("validation");
    expect(await code(saveTemplate(db, owner, { name: "Facial", fields: [] }))).toBe("validation");
    await saveTemplate(db, owner, { name: "Facial", fields: STARTER_FIELDS });
    expect(await code(saveTemplate(db, owner, { name: "facial", fields: STARTER_FIELDS }))).toBe("validation");
  });

  it("editar mantém o id; renomear para o próprio nome não conflita", async () => {
    const { id } = await saveTemplate(db, owner, { name: "Facial", fields: STARTER_FIELDS });
    const again = await saveTemplate(db, owner, { id, name: "Facial", fields: [field({ id: "so", label: "Só uma" })] });
    expect(again.id).toBe(id);
    const [row] = await listTemplates(db, a.tenantId);
    expect(row.fields).toHaveLength(1);
  });

  it("no máximo 10 modelos por salão", async () => {
    for (let i = 0; i < MAX_TEMPLATES; i++) await saveTemplate(db, owner, { name: `Modelo ${i}`, fields: STARTER_FIELDS });
    expect(await code(saveTemplate(db, owner, { name: "Um a mais", fields: STARTER_FIELDS }))).toBe("validation");
  });

  it("modelo em uso por serviço não pode ser excluído e a mensagem cita os serviços", async () => {
    const { id } = await saveTemplate(db, owner, { name: "Facial", fields: STARTER_FIELDS });
    await db.update(services).set({ anamnesisTemplateId: id }).where(eq(services.id, a.serviceIds[0]));
    const [row] = await listTemplates(db, a.tenantId);
    expect(row.usedBy.map((s) => s.id)).toEqual([a.serviceIds[0]]);
    await expect(deleteTemplate(db, owner, id)).rejects.toThrow(/em uso/i);
    expect(await listTemplates(db, a.tenantId)).toHaveLength(1);
  });

  it("não mexe em modelo de outro salão", async () => {
    const { id } = await saveTemplate(db, owner, { name: "Facial", fields: STARTER_FIELDS });
    const other: PanelActor = { tenantId: b.tenantId, userId: b.ownerId, role: "owner" };
    expect(await code(deleteTemplate(db, other, id))).toBe("not_found");
    expect(await code(saveTemplate(db, other, { id, name: "Invasor", fields: STARTER_FIELDS }))).toBe("not_found");
    expect(await listTemplates(db, b.tenantId)).toHaveLength(0);
  });
});

describe("configuração geral com vários modelos", () => {
  let db: Db;
  let a: PublicSeed;
  let owner: PanelActor;
  beforeEach(async () => {
    db = await createTestDb();
    a = await seedBookable(db);
    owner = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" };
  });

  it("a ficha atual (saveAnamnesisConfig) vira o modelo 'Ficha padrão'", async () => {
    await saveAnamnesisConfig(db, owner, { enabled: true, fields: STARTER_FIELDS });
    const rows = await db.select().from(anamnesisTemplates).where(eq(anamnesisTemplates.tenantId, a.tenantId));
    expect(rows.map((r) => r.name)).toEqual(["Ficha padrão"]);
  });

  it("getAnamnesisConfig devolve a união dos modelos sem repetir pergunta", async () => {
    await saveTemplate(db, owner, { name: "A", fields: [field({ id: "alergias", label: "Tem alergia?" }), field({ id: "x", label: "Só A" })] });
    await saveTemplate(db, owner, { name: "B", fields: [field({ id: "alergias", label: "Tem alergia?" }), field({ id: "y", label: "Só B" })] });
    await setAnamnesisEnabled(db, owner, true);
    const config = await getAnamnesisConfig(db, a.tenantId);
    expect(config.enabled).toBe(true);
    expect(config.fields.map((f) => f.label)).toEqual(["Tem alergia?", "Só A", "Só B"]);
  });

  it("ligar exige ao menos um modelo; desligar mantém os modelos", async () => {
    expect(await code(setAnamnesisEnabled(db, owner, true))).toBe("validation");
    await saveTemplate(db, owner, { name: "A", fields: STARTER_FIELDS });
    await setAnamnesisEnabled(db, owner, true);
    await setAnamnesisEnabled(db, owner, false);
    expect(await listTemplates(db, a.tenantId)).toHaveLength(1);
    expect((await getAnamnesisConfig(db, a.tenantId)).enabled).toBe(false);
  });

  it("a equipe preenche com um modelo escolhido sem apagar respostas de outras perguntas", async () => {
    const fa = await saveTemplate(db, owner, { name: "A", fields: [field({ id: "alergias", label: "Tem alergia?" })] });
    const fb = await saveTemplate(db, owner, { name: "B", fields: [field({ id: "gestante", label: "Está grávida?" })] });
    await setAnamnesisEnabled(db, owner, true);
    const [client] = await db.insert(customers).values({ tenantId: a.tenantId, name: "Marina", phone: "11911112222" }).returning();
    await saveAnamnesis(db, owner, client.id, { answers: { alergias: { value: "yes" } }, consent: true, templateId: fa.id });
    await saveAnamnesis(db, owner, client.id, { answers: { gestante: { value: "no" } }, consent: false, templateId: fb.id });
    const { record } = await getAnamnesis(db, owner, client.id);
    expect(record?.answers.map((x) => [x.label, x.value])).toEqual([["Tem alergia?", "yes"], ["Está grávida?", "no"]]);
    expect(await db.select().from(anamnesisRecords)).toHaveLength(1);
    // Modelo de outro salão ou inexistente é recusado.
    expect(await code(saveAnamnesis(db, owner, client.id, { answers: {}, consent: true, templateId: crypto.randomUUID() }))).toBe("not_found");
  });
});
