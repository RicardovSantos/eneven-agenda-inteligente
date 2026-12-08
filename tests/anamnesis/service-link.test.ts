import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db/types";
import { STARTER_FIELDS } from "@/lib/anamnesis";
import { CatalogError, listServices, saveService } from "@/server/catalog";
import { saveTemplate } from "@/server/anamnesis/templates";
import { seedProfessional, seedTenant } from "../helpers/agenda-fixtures";
import { createTestDb } from "../helpers/test-db";

let db: Db;
let tenantId: string;
let otherTenantId: string;
let proId: string;
let owner: { tenantId: string; userId: string; role: "owner" };

beforeEach(async () => {
  db = await createTestDb();
  tenantId = (await seedTenant(db, "salao-a")).id;
  otherTenantId = (await seedTenant(db, "salao-b")).id;
  proId = (await seedProfessional(db, tenantId)).id;
  owner = { tenantId, userId: crypto.randomUUID(), role: "owner" };
});

const base = { durationMin: 30, bufferAfterMin: 0, priceCents: 5000, visible: true };
const rowOf = async (id: string) => (await listServices(db, tenantId)).find((s) => s.id === id)!;

describe("modelo de anamnese no serviço", () => {
  it("vincula um modelo e a obrigatoriedade; serviços existentes continuam sem modelo", async () => {
    const plain = await saveService(db, tenantId, { ...base, name: "Manicure", professionalIds: [proId] });
    expect(await rowOf(plain.id)).toMatchObject({ anamnesisTemplateId: null, anamnesisRequired: false });

    const tpl = await saveTemplate(db, owner, { name: "Facial", fields: STARTER_FIELDS });
    const facial = await saveService(db, tenantId, { ...base, name: "Limpeza de pele", professionalIds: [proId], anamnesisTemplateId: tpl.id, anamnesisRequired: true });
    expect(await rowOf(facial.id)).toMatchObject({ anamnesisTemplateId: tpl.id, anamnesisRequired: true });
  });

  it("obrigatória sem modelo vira não obrigatória", async () => {
    const svc = await saveService(db, tenantId, { ...base, name: "Corte", professionalIds: [proId], anamnesisTemplateId: null, anamnesisRequired: true });
    expect(await rowOf(svc.id)).toMatchObject({ anamnesisTemplateId: null, anamnesisRequired: false });
  });

  it("tirar o modelo limpa a obrigatoriedade; trocar de modelo mantém o serviço", async () => {
    const a = await saveTemplate(db, owner, { name: "A", fields: STARTER_FIELDS });
    const b = await saveTemplate(db, owner, { name: "B", fields: STARTER_FIELDS });
    const svc = await saveService(db, tenantId, { ...base, name: "Peeling", professionalIds: [proId], anamnesisTemplateId: a.id, anamnesisRequired: true });
    await saveService(db, tenantId, { ...base, id: svc.id, name: "Peeling", professionalIds: [proId], anamnesisTemplateId: b.id, anamnesisRequired: false });
    expect(await rowOf(svc.id)).toMatchObject({ anamnesisTemplateId: b.id, anamnesisRequired: false });
    await saveService(db, tenantId, { ...base, id: svc.id, name: "Peeling", professionalIds: [proId], anamnesisTemplateId: null });
    expect(await rowOf(svc.id)).toMatchObject({ anamnesisTemplateId: null, anamnesisRequired: false });
  });

  it("editar o serviço sem informar o modelo não mexe no vínculo", async () => {
    const a = await saveTemplate(db, owner, { name: "A", fields: STARTER_FIELDS });
    const svc = await saveService(db, tenantId, { ...base, name: "Peeling", professionalIds: [proId], anamnesisTemplateId: a.id, anamnesisRequired: true });
    await saveService(db, tenantId, { ...base, id: svc.id, name: "Peeling novo", professionalIds: [proId] });
    expect(await rowOf(svc.id)).toMatchObject({ name: "Peeling novo", anamnesisTemplateId: a.id, anamnesisRequired: true });
  });

  it("modelo de outro salão ou inexistente é recusado", async () => {
    const foreign = await saveTemplate(db, { tenantId: otherTenantId, userId: crypto.randomUUID(), role: "owner" }, { name: "Dela", fields: STARTER_FIELDS });
    for (const id of [foreign.id, crypto.randomUUID(), "nao-e-uuid"]) {
      const error = await saveService(db, tenantId, { ...base, name: "X", professionalIds: [proId], anamnesisTemplateId: id }).catch((e) => e);
      expect(error).toBeInstanceOf(CatalogError);
      expect((error as CatalogError).fieldErrors).toHaveProperty("anamnesisTemplateId");
    }
    expect(await listServices(db, tenantId)).toHaveLength(0);
  });
});
