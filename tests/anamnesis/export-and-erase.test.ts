import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { anamnesisRecords, anamnesisSettings, bookingAnamnesis, bookings, customers, services } from "@/db/schema";
import type { Db } from "@/db/types";
import type { AnamnesisField } from "@/lib/anamnesis";
import { saveTemplate } from "@/server/anamnesis/templates";
import { exportTenantAgenda } from "@/server/export/agenda";
import { bookPublic } from "@/server/public/booking";
import { resetRateLimitsForTests } from "@/server/security/limits";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";
import { createTestDb } from "../helpers/test-db";

const field = (over: Partial<AnamnesisField> & { id: string; label: string }): AnamnesisField => ({
  type: "yesno", required: false, options: [], detail: false, alert: false, ...over,
});
const NOW = new Date("2030-01-01T12:00:00.000Z");

let db: Db;

/** Salão com módulo ligado, um modelo no serviço 0 e um agendamento público com ficha preenchida. */
async function seedWithAnswer(secret: string) {
  const seed: PublicSeed = await seedBookable(db);
  const owner = { tenantId: seed.tenantId, userId: seed.ownerId, role: "owner" as const };
  const t = await saveTemplate(db, owner, { name: "Facial", fields: [field({ id: "obs", label: "Observações", type: "long" })] });
  await db.update(services).set({ anamnesisTemplateId: t.id, anamnesisRequired: true }).where(eq(services.id, seed.serviceIds[0]));
  await db.insert(anamnesisSettings).values({ tenantId: seed.tenantId, enabled: true });
  const result = await bookPublic(
    db,
    seed.slug,
    {
      serviceIds: [seed.serviceIds[0]], professionalId: "any", startsAt: new Date("2030-01-07T10:00:00.000-03:00").toISOString(),
      name: "Paula Souza", phone: "(11) 98765-4321", email: "", consent: true,
      anamnesis: { skipped: false, consent: true, answers: { obs: secret } },
    },
    { ip: "7.7.7.7", now: NOW },
  );
  expect(result.ok).toBe(true);
  return { seed, templateId: t.id };
}

beforeEach(async () => {
  resetRateLimitsForTests();
  db = await createTestDb();
});

describe("exportação e exclusão da ficha enviada no agendamento", () => {
  it("exporta modelos e respostas do próprio salão, sem as de outro", async () => {
    const a = await seedWithAnswer("resposta-do-salao-a");
    resetRateLimitsForTests();
    await seedWithAnswer("resposta-do-salao-b");
    const data = await exportTenantAgenda(db, { userId: a.seed.ownerId, tenantId: a.seed.tenantId });
    expect(data.version).toBe(6);
    expect(data.anamnesis.templates).toEqual([expect.objectContaining({ id: a.templateId, name: "Facial" })]);
    expect(data.anamnesis.bookingAnswers).toHaveLength(1);
    expect(data.services.find((s) => s.id === a.seed.serviceIds[0])).toMatchObject({ anamnesisTemplateId: a.templateId, anamnesisRequired: true });
    const json = JSON.stringify(data);
    expect(json).toContain("resposta-do-salao-a");
    expect(json).not.toContain("resposta-do-salao-b");
    expect(json).not.toContain("importedByUserId");
  });

  it("apagar o agendamento apaga as respostas dele", async () => {
    const { seed } = await seedWithAnswer("x");
    await db.delete(bookings).where(eq(bookings.tenantId, seed.tenantId));
    expect(await db.select().from(bookingAnamnesis)).toHaveLength(0);
    // A ficha do cliente é outra coisa e continua.
    expect(await db.select().from(anamnesisRecords)).toHaveLength(1);
  });

  it("apagar o cliente apaga a ficha dele e nada fica órfão", async () => {
    const { seed } = await seedWithAnswer("x");
    // O banco não deixa apagar cliente com agendamentos (RESTRICT): primeiro os agendamentos, depois a pessoa.
    await db.delete(bookings).where(eq(bookings.tenantId, seed.tenantId));
    await db.delete(customers).where(eq(customers.tenantId, seed.tenantId));
    expect(await db.select().from(bookingAnamnesis)).toHaveLength(0);
    expect(await db.select().from(anamnesisRecords)).toHaveLength(0);
  });
});
