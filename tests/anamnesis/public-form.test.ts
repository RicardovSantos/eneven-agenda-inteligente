import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { anamnesisSettings, services } from "@/db/schema";
import type { Db } from "@/db/types";
import type { AnamnesisField } from "@/lib/anamnesis";
import { getPublicAnamnesisForm } from "@/server/anamnesis/public-form";
import { saveTemplate } from "@/server/anamnesis/templates";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";
import { createTestDb } from "../helpers/test-db";

const field = (over: Partial<AnamnesisField> & { id: string; label: string }): AnamnesisField => ({
  type: "yesno", required: false, options: [], detail: false, alert: false, ...over,
});

let db: Db;
let seed: PublicSeed;
let owner: { tenantId: string; userId: string; role: "owner" };

const enable = (enabled = true) =>
  db.insert(anamnesisSettings).values({ tenantId: seed.tenantId, enabled }).onConflictDoUpdate({ target: anamnesisSettings.tenantId, set: { enabled } });
const link = (serviceId: string, templateId: string | null, required = false) =>
  db.update(services).set({ anamnesisTemplateId: templateId, anamnesisRequired: required }).where(eq(services.id, serviceId));

beforeEach(async () => {
  db = await createTestDb();
  seed = await seedBookable(db, { servicesCount: 3 });
  owner = { tenantId: seed.tenantId, userId: seed.ownerId, role: "owner" };
});

describe("formulário público da anamnese", () => {
  it("é nulo com o módulo desligado, mesmo com serviço ligado a modelo", async () => {
    const t = await saveTemplate(db, owner, { name: "Facial", fields: [field({ id: "alergia", label: "Alergia?" })] });
    await link(seed.serviceIds[0], t.id, true);
    await enable(false);
    expect(await getPublicAnamnesisForm(db, seed.tenantId, [seed.serviceIds[0]])).toBeNull();
  });

  it("é nulo quando nenhum serviço escolhido tem modelo", async () => {
    const t = await saveTemplate(db, owner, { name: "Facial", fields: [field({ id: "alergia", label: "Alergia?" })] });
    await link(seed.serviceIds[0], t.id);
    await enable();
    expect(await getPublicAnamnesisForm(db, seed.tenantId, [seed.serviceIds[1]])).toBeNull();
  });

  it("une dois modelos sem repetir a pergunta igual e marca mustFill se algum for obrigatório", async () => {
    const a = await saveTemplate(db, owner, { name: "A", fields: [field({ id: "alergia", label: "Tem alergia?" }), field({ id: "gestante", label: "Gestante?" })] });
    const b = await saveTemplate(db, owner, { name: "B", fields: [field({ id: "alergia", label: "tem alergia?" }), field({ id: "pele", label: "Pele sensível?" })] });
    await link(seed.serviceIds[0], a.id, false);
    await link(seed.serviceIds[1], b.id, false);
    await enable();
    const form = await getPublicAnamnesisForm(db, seed.tenantId, [seed.serviceIds[0], seed.serviceIds[1]]);
    expect(form?.fields.map((f) => f.label)).toEqual(["Tem alergia?", "Gestante?", "Pele sensível?"]);
    expect(form?.mustFill).toBe(false);

    await link(seed.serviceIds[1], b.id, true);
    expect((await getPublicAnamnesisForm(db, seed.tenantId, [seed.serviceIds[0], seed.serviceIds[1]]))?.mustFill).toBe(true);
    // Só o serviço opcional: continua opcional.
    expect((await getPublicAnamnesisForm(db, seed.tenantId, [seed.serviceIds[0]]))?.mustFill).toBe(false);
  });

  it("não usa serviço de outro salão", async () => {
    const other = await seedBookable(db);
    await enable();
    expect(await getPublicAnamnesisForm(db, seed.tenantId, [other.serviceIds[0]])).toBeNull();
  });
});
