import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { anamnesisRecords, anamnesisSettings, bookingAnamnesis, bookings, customers, professionals, services, users } from "@/db/schema";
import type { Db } from "@/db/types";
import type { AnamnesisField } from "@/lib/anamnesis";
import { AnamnesisError, getAnamnesis, getBookingAnamnesis, importBookingAnamnesis } from "@/server/anamnesis";
import type { PanelActor } from "@/server/agenda/panel-ops";
import { saveTemplate } from "@/server/anamnesis/templates";
import { bookPublic } from "@/server/public/booking";
import { resetRateLimitsForTests } from "@/server/security/limits";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";
import { createTestDb } from "../helpers/test-db";

const field = (over: Partial<AnamnesisField> & { id: string; label: string }): AnamnesisField => ({
  type: "yesno", required: false, options: [], detail: false, alert: false, ...over,
});
const NOW = new Date("2030-01-01T12:00:00.000Z");
const MONDAY_10 = new Date("2030-01-07T10:00:00.000-03:00");

let db: Db;
let seed: PublicSeed;
let owner: { tenantId: string; userId: string; role: "owner" };

const book = (over: Record<string, unknown> = {}) =>
  bookPublic(
    db,
    seed.slug,
    {
      serviceIds: [seed.serviceIds[0]],
      professionalId: "any",
      startsAt: MONDAY_10.toISOString(),
      name: "Paula Souza",
      phone: "(11) 98765-4321",
      email: "",
      consent: true,
      ...over,
    },
    { ip: "9.9.9.9", now: NOW },
  );
const yes = { alergia: { value: "yes", detail: "Látex" } };
const answered = { skipped: false, consent: true, answers: yes };
const countBookings = async () => (await db.select().from(bookings).where(eq(bookings.tenantId, seed.tenantId))).length;

/** Liga o módulo e o serviço 0 a um modelo (obrigatório ou não). */
async function setup(required: boolean) {
  const t = await saveTemplate(db, owner, { name: "Facial", fields: [field({ id: "alergia", label: "Tem alergia?", detail: true, alert: true, required: true }), field({ id: "obs", label: "Observações", type: "long" })] });
  await db.update(services).set({ anamnesisTemplateId: t.id, anamnesisRequired: required }).where(eq(services.id, seed.serviceIds[0]));
  await db.insert(anamnesisSettings).values({ tenantId: seed.tenantId, enabled: true }).onConflictDoUpdate({ target: anamnesisSettings.tenantId, set: { enabled: true } });
}

beforeEach(async () => {
  resetRateLimitsForTests();
  db = await createTestDb();
  seed = await seedBookable(db, { servicesCount: 2 });
  owner = { tenantId: seed.tenantId, userId: seed.ownerId, role: "owner" };
});

describe("ficha de anamnese no agendamento público", () => {
  it("sem formulário, ignora qualquer ficha enviada e agenda normalmente", async () => {
    const result = await book({ anamnesis: answered });
    expect(result.ok).toBe(true);
    expect(await db.select().from(bookingAnamnesis)).toHaveLength(0);
  });

  it("obrigatória sem respostas recusa e nada é criado", async () => {
    await setup(true);
    const result = await book();
    expect(result).toMatchObject({ ok: false, code: "validation" });
    const empty = await book({ anamnesis: { skipped: false, consent: true, answers: {} } });
    expect(empty).toMatchObject({ ok: false, code: "validation", fieldErrors: expect.any(Object) });
    expect(await countBookings()).toBe(0);
    expect(await db.select().from(customers).where(eq(customers.tenantId, seed.tenantId))).toHaveLength(0);
  });

  it("recusa pular quando obrigatória", async () => {
    await setup(true);
    const result = await book({ anamnesis: { skipped: true, consent: false } });
    expect(result).toMatchObject({ ok: false, code: "validation" });
    expect(await countBookings()).toBe(0);
  });

  it("opcional: pode pular e grava como pulada (sem respostas nem ficha)", async () => {
    await setup(false);
    const result = await book({ anamnesis: { skipped: true, consent: false } });
    expect(result.ok).toBe(true);
    const [row] = await db.select().from(bookingAnamnesis);
    expect(row).toMatchObject({ skipped: true, answers: [], consentAt: null });
    expect(await db.select().from(anamnesisRecords)).toHaveLength(0);
  });

  it("recusa resposta de pergunta que não pertence ao formulário", async () => {
    await setup(false);
    const result = await book({ anamnesis: { skipped: false, consent: true, answers: { ...yes, intrusa: "x" } } });
    expect(result).toMatchObject({ ok: false, code: "validation" });
    expect(await countBookings()).toBe(0);
  });

  it("exige consentimento ao preencher", async () => {
    await setup(false);
    const result = await book({ anamnesis: { skipped: false, consent: false, answers: yes } });
    expect(result).toMatchObject({ ok: false, code: "validation" });
    expect(await countBookings()).toBe(0);
  });

  it("cliente novo: respostas entram direto na ficha e ficam importadas", async () => {
    await setup(true);
    const result = await book({ anamnesis: answered });
    expect(result.ok).toBe(true);
    const [row] = await db.select().from(bookingAnamnesis);
    expect(row.skipped).toBe(false);
    expect(row.importedAt).not.toBeNull();
    expect(row.consentAt).not.toBeNull();
    const [record] = await db.select().from(anamnesisRecords);
    expect(record.customerId).toBe(row.customerId);
    expect(record.filledByUserId).toBeNull();
    expect(record.answers).toMatchObject([{ id: "alergia", value: "yes", detail: "Látex", alert: true }]);
  });

  it("cliente existente com ficha: respostas ficam pendentes e a ficha original não muda", async () => {
    await setup(true);
    const first = await book({ anamnesis: answered, startsAt: new Date("2030-01-07T11:00:00.000-03:00").toISOString() });
    expect(first.ok).toBe(true);
    const [before] = await db.select().from(anamnesisRecords);

    // Outra pessoa digita o mesmo telefone e responde diferente.
    const second = await book({ anamnesis: { skipped: false, consent: true, answers: { alergia: { value: "no" } } } });
    expect(second.ok).toBe(true);
    const rows = await db.select().from(bookingAnamnesis);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.importedAt === null)).toHaveLength(1);

    const [after] = await db.select().from(anamnesisRecords);
    expect(after.answers).toEqual(before.answers);
    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  it("falha ao gravar a ficha desfaz o agendamento (mesma transação)", async () => {
    await setup(false);
    const { createBooking } = await import("@/server/agenda/bookings");
    await expect(
      createBooking(
        db,
        seed.tenantId,
        {
          serviceIds: [seed.serviceIds[0]],
          professionalId: "any",
          startsAt: MONDAY_10,
          customer: { name: "Paula", phone: "11987654321" },
          source: "public",
          afterCreate: async () => {
            throw new Error("falha na ficha");
          },
        },
        NOW,
      ),
    ).rejects.toThrow("falha na ficha");
    expect(await countBookings()).toBe(0);
    expect(await db.select().from(customers).where(eq(customers.tenantId, seed.tenantId))).toHaveLength(0);
  });
});

describe("equipe vê e importa a ficha enviada pelo cliente", () => {
  const code = async (p: Promise<unknown>) => {
    try { await p; } catch (e) { return e instanceof AnamnesisError ? e.code : `outro: ${String(e)}`; }
    return "ok";
  };
  const bookingIds = async () => (await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.tenantId, seed.tenantId)).orderBy(bookings.startsAt)).map((b) => b.id);
  const at = (hour: number) => new Date(`2030-01-07T${String(hour).padStart(2, "0")}:00:00.000-03:00`).toISOString();

  /** Primeiro agendamento cria a ficha; o segundo (mesmo telefone) fica pendente. */
  async function twoBookings() {
    await setup(true);
    await book({ anamnesis: answered, startsAt: at(10) });
    await book({ anamnesis: { skipped: false, consent: true, answers: { alergia: { value: "no" }, obs: "Pele seca" } }, startsAt: at(11) });
    const [first, second] = await bookingIds();
    return { first, second };
  }

  it("mostra preenchida, pendente, pulada e nenhuma", async () => {
    const { first, second } = await twoBookings();
    expect((await getBookingAnamnesis(db, owner, first)).status).toBe("filled");
    const pending = await getBookingAnamnesis(db, owner, second);
    expect(pending.status).toBe("pending_import");
    expect(pending.answers).toHaveLength(2);

    await db.update(services).set({ anamnesisRequired: false }).where(eq(services.id, seed.serviceIds[0]));
    await book({ anamnesis: { skipped: true, consent: false }, startsAt: at(12) });
    const third = (await bookingIds())[2];
    expect((await getBookingAnamnesis(db, owner, third)).status).toBe("skipped");

    await db.update(anamnesisSettings).set({ enabled: false }).where(eq(anamnesisSettings.tenantId, seed.tenantId));
    expect(await code(getBookingAnamnesis(db, owner, first))).toBe("disabled");
  });

  it("importar mescla na ficha sem apagar outras respostas e não duplica ao repetir", async () => {
    const { second } = await twoBookings();
    const customerId = (await getBookingAnamnesis(db, owner, second)).customerId;
    // Resposta que só existe na ficha antiga e deve sobreviver.
    const [record] = await db.select().from(anamnesisRecords);
    await db.update(anamnesisRecords).set({ answers: [...(record.answers as unknown[]), { id: "antiga", label: "Só na ficha", type: "short", value: "x", alert: false }] });

    await importBookingAnamnesis(db, owner, second);
    await importBookingAnamnesis(db, owner, second);
    const { record: merged } = await getAnamnesis(db, owner, customerId);
    const byLabel = Object.fromEntries(merged!.answers.map((a) => [a.label, a.value]));
    expect(byLabel).toMatchObject({ "Tem alergia?": "no", Observações: "Pele seca", "Só na ficha": "x" });
    expect(merged!.answers).toHaveLength(3);
    expect((await getBookingAnamnesis(db, owner, second)).status).toBe("filled");
    const [row] = await db.select().from(bookingAnamnesis).where(eq(bookingAnamnesis.bookingId, second));
    expect(row.importedByUserId).toBe(owner.userId);
  });

  it("recusa importar quando foi pulada ou não há ficha", async () => {
    await setup(false);
    await book({ anamnesis: { skipped: true, consent: false } });
    const [id] = await bookingIds();
    expect(await code(importBookingAnamnesis(db, owner, id))).toBe("not_found");
    expect(await code(importBookingAnamnesis(db, owner, crypto.randomUUID()))).toBe("not_found");
  });

  it("profissional que nunca atendeu o cliente não vê nem importa; sem módulo, recusa", async () => {
    const { second } = await twoBookings();
    const [staffUser] = await db.insert(users).values({ name: "Outra", email: "outra-pro@example.com" }).returning();
    const [other] = await db.insert(professionals).values({ tenantId: seed.tenantId, name: "Outra", userId: staffUser.id }).returning();
    expect(other.id).toBeTruthy();
    const staff: PanelActor = { tenantId: seed.tenantId, userId: staffUser.id, role: "staff" };
    expect(await code(getBookingAnamnesis(db, staff, second))).toBe("not_found");
    expect(await code(importBookingAnamnesis(db, staff, second))).toBe("not_found");
  });

  it("não alcança agendamento de outro salão", async () => {
    const { second } = await twoBookings();
    const other = await seedBookable(db);
    const stranger: PanelActor = { tenantId: other.tenantId, userId: other.ownerId, role: "owner" };
    expect(await code(getBookingAnamnesis(db, stranger, second))).toBe("not_found");
  });
});
