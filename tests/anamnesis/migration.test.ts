import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { anamnesisSettings, anamnesisTemplates, bookingAnamnesis, bookings, customers, services } from "@/db/schema";
import { bookingValues, seedBooking, seedCustomer, seedProfessional, seedTenant } from "../helpers/agenda-fixtures";
import { seedBookable } from "../helpers/public-fixtures";
import { createTestDb } from "../helpers/test-db";

const FIELDS = [{ id: "alergias", label: "Tem alguma alergia?", type: "yesno", required: false, options: [], detail: true, alert: true }];

describe("migração da anamnese por serviço", () => {
  it("copia a ficha atual para o modelo 'Ficha padrão' (só quem já tem campos)", async () => {
    const db = await createTestDb();
    const a = await seedTenant(db);
    const b = await seedTenant(db);
    await db.insert(anamnesisSettings).values({ tenantId: a.id, enabled: true, fields: FIELDS });
    await db.insert(anamnesisSettings).values({ tenantId: b.id, enabled: false, fields: [] });
    const file = readFileSync("drizzle/0047_anamnese_por_servico.sql", "utf8");
    const copy = file.match(/insert into "anamnesis_templates"[\s\S]*?;/i)?.[0];
    expect(copy, "a migração precisa copiar os modelos atuais").toBeTruthy();
    await db.execute(sql.raw(copy!));
    const rows = await db.select().from(anamnesisTemplates);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantId: a.id, name: "Ficha padrão", fields: FIELDS });
    // Rodar duas vezes não duplica.
    await db.execute(sql.raw(copy!));
    expect(await db.select().from(anamnesisTemplates)).toHaveLength(1);
  });

  it("serviços existentes ficam sem modelo e sem obrigatoriedade", async () => {
    const db = await createTestDb();
    const seed = await seedBookable(db);
    const rows = await db.select().from(services).where(eq(services.tenantId, seed.tenantId));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).toMatchObject({ anamnesisTemplateId: null, anamnesisRequired: false });
  });

  it("modelo: nome único no salão sem diferenciar maiúsculas; serviço só aceita modelo do próprio salão", async () => {
    const db = await createTestDb();
    const a = await seedTenant(db);
    const b = await seedTenant(db);
    await db.insert(anamnesisTemplates).values({ tenantId: a.id, name: "Estética", fields: [] });
    await expect(db.insert(anamnesisTemplates).values({ tenantId: a.id, name: "estética", fields: [] })).rejects.toThrow();
    await db.insert(anamnesisTemplates).values({ tenantId: b.id, name: "Estética", fields: [] });
    const [other] = await db.select().from(anamnesisTemplates).where(eq(anamnesisTemplates.tenantId, b.id));
    const seed = await seedBookable(db);
    const [svc] = await db.select().from(services).where(eq(services.tenantId, seed.tenantId)).limit(1);
    await expect(db.update(services).set({ anamnesisTemplateId: other.id }).where(eq(services.id, svc.id))).rejects.toThrow();
  });

  it("obrigatória só existe com modelo", async () => {
    const db = await createTestDb();
    const seed = await seedBookable(db);
    const [svc] = await db.select().from(services).where(eq(services.tenantId, seed.tenantId)).limit(1);
    await expect(db.update(services).set({ anamnesisRequired: true }).where(eq(services.id, svc.id))).rejects.toThrow();
    const [tpl] = await db.insert(anamnesisTemplates).values({ tenantId: seed.tenantId, name: "Ficha", fields: [] }).returning();
    await db.update(services).set({ anamnesisTemplateId: tpl.id, anamnesisRequired: true }).where(eq(services.id, svc.id));
    // Modelo em uso não pode ser apagado.
    await expect(db.delete(anamnesisTemplates).where(eq(anamnesisTemplates.id, tpl.id))).rejects.toThrow();
  });

  it("respostas do agendamento: uma por agendamento, apagadas com o agendamento e com o cliente, pulada sem respostas", async () => {
    const db = await createTestDb();
    const tenant = await seedTenant(db);
    const booking = await seedBooking(db, tenant.id);
    const row = { tenantId: tenant.id, bookingId: booking.id, customerId: booking.customerId, answers: [], skipped: true };
    await db.insert(bookingAnamnesis).values(row);
    await expect(db.insert(bookingAnamnesis).values(row)).rejects.toThrow();
    await db.delete(bookingAnamnesis);
    await expect(db.insert(bookingAnamnesis).values({ ...row, answers: [{ id: "x" }] })).rejects.toThrow();
    await expect(db.insert(bookingAnamnesis).values({ ...row, consentAt: new Date() })).rejects.toThrow();
    await db.insert(bookingAnamnesis).values({ ...row, skipped: false, answers: [{ id: "x" }], consentAt: new Date() });
    await db.delete(bookings).where(eq(bookings.id, booking.id));
    expect(await db.select().from(bookingAnamnesis)).toHaveLength(0);

    const customer = await seedCustomer(db, tenant.id, "5511988880000");
    const pro = await seedProfessional(db, tenant.id);
    const [second] = await db.insert(bookings).values(bookingValues(tenant.id, pro.id, customer.id)).returning();
    await db.insert(bookingAnamnesis).values({ tenantId: tenant.id, bookingId: second.id, customerId: second.customerId, skipped: true });
    await db.delete(bookings).where(eq(bookings.id, second.id));
    await db.delete(customers).where(eq(customers.id, second.customerId));
    expect(await db.select().from(bookingAnamnesis)).toHaveLength(0);
  });
});
