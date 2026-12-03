import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { bookings, professionals } from "@/db/schema";
import type { Db } from "@/db/types";
import { createBooking } from "@/server/agenda/bookings";
import { completeBooking, type PanelActor } from "@/server/agenda/panel-ops";
import { calculatePeriod, closeCommission, createAdvance, deleteAdvance, FinanceError, listClosings, listOpenAdvances, previewCommissions } from "@/server/finance/closings";
import { saveFinanceFlags } from "@/server/finance/settings";
import { createTestDb } from "../helpers/test-db";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";

const NOW = new Date("2030-01-01T12:00:00.000Z");
const PERIOD = { from: "2030-01-01", to: "2030-01-31" };
let db: Db;
let a: PublicSeed;
let owner: PanelActor;

async function bookAndComplete(seed: PublicSeed, hhmm: string, charged: number | null, pro = 0) {
  const { bookingId } = await createBooking(
    db,
    seed.tenantId,
    {
      serviceIds: [seed.serviceIds[0]],
      professionalId: seed.proIds[pro],
      startsAt: new Date(`2030-01-07T${hhmm}:00.000-03:00`),
      customer: { name: "Ana", phone: `(11) 9${hhmm.replace(":", "")}0-0000`.replace(/\D/g, "").slice(0, 11) },
      source: "panel",
    },
    NOW,
  );
  await completeBooking(db, { tenantId: seed.tenantId, userId: seed.ownerId, role: "owner" }, bookingId, { chargedCents: charged, paymentMethod: "pix" });
  return bookingId;
}

beforeEach(async () => {
  db = await createTestDb();
  a = await seedBookable(db, { pros: 2 });
  owner = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" };
  await saveFinanceFlags(db, a.tenantId, { paymentsEnabled: true, commissionsEnabled: true });
  await db.update(professionals).set({ commissionPercent: 50 }).where(eq(professionals.id, a.proIds[0]));
});

describe("fechamento de comissão", () => {
  it("a prévia soma exatamente as reservas do profissional no período", async () => {
    await bookAndComplete(a, "10:00", 10000);
    await bookAndComplete(a, "11:00", 3001);
    const [row] = await previewCommissions(db, owner, PERIOD);
    expect(row).toMatchObject({ professionalId: a.proIds[0], bookingsCount: 2, grossCents: 13001, commissionCents: 5000 + 1501, uncalculated: 0, advancesCents: 0, netCents: 6501 });
  });

  it("fecha, desconta os vales e não deixa fechar de novo as mesmas reservas", async () => {
    const id = await bookAndComplete(a, "10:00", 10000);
    await createAdvance(db, owner, { professionalId: a.proIds[0], amountCents: 1200, date: "2030-01-05", note: "vale" });
    const closed = await closeCommission(db, owner, { professionalId: a.proIds[0], from: PERIOD.from, to: PERIOD.to, paidMethod: "pix", note: null });
    expect(closed.netCents).toBe(5000 - 1200);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
    expect(b.commissionClosingId).toBe(closed.id);
    expect(await listOpenAdvances(db, owner)).toHaveLength(0);
    const [item] = await listClosings(db, owner);
    expect(item).toMatchObject({ commissionCents: 5000, advancesCents: 1200, netCents: 3800, bookingsCount: 1, grossCents: 10000 });
    await expect(closeCommission(db, owner, { professionalId: a.proIds[0], from: PERIOD.from, to: PERIOD.to, paidMethod: null, note: null })).rejects.toBeInstanceOf(FinanceError);
    expect(await previewCommissions(db, owner, PERIOD)).toEqual([]);
  });

  it("vales maiores que a comissão bloqueiam o fechamento e nada é gravado", async () => {
    const id = await bookAndComplete(a, "10:00", 1000);
    await createAdvance(db, owner, { professionalId: a.proIds[0], amountCents: 9000, date: "2030-01-05", note: null });
    await expect(closeCommission(db, owner, { professionalId: a.proIds[0], from: PERIOD.from, to: PERIOD.to, paidMethod: null, note: null })).rejects.toThrow(/vales/);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
    expect(b.commissionClosingId).toBeNull();
    expect(await listClosings(db, owner)).toHaveLength(0);
  });

  it("atendidos sem comissão calculada bloqueiam o fechamento até calcular", async () => {
    const id = await bookAndComplete(a, "10:00", 10000);
    await db.update(bookings).set({ commissionCents: null }).where(eq(bookings.id, id));
    expect((await previewCommissions(db, owner, PERIOD))[0].uncalculated).toBe(1);
    await expect(closeCommission(db, owner, { professionalId: a.proIds[0], from: PERIOD.from, to: PERIOD.to, paidMethod: null, note: null })).rejects.toThrow(/Calcular/);
    expect(await calculatePeriod(db, owner, PERIOD)).toBe(1);
    expect((await closeCommission(db, owner, { professionalId: a.proIds[0], from: PERIOD.from, to: PERIOD.to, paidMethod: null, note: null })).netCents).toBe(5000);
  });

  it("não mistura profissionais nem períodos", async () => {
    await bookAndComplete(a, "10:00", 10000, 0);
    await bookAndComplete(a, "11:00", 10000, 1);
    await closeCommission(db, owner, { professionalId: a.proIds[0], from: PERIOD.from, to: PERIOD.to, paidMethod: null, note: null });
    const rows = await previewCommissions(db, owner, PERIOD);
    expect(rows.map((r) => r.professionalId)).toEqual([a.proIds[1]]);
    expect(await previewCommissions(db, owner, { from: "2030-02-01", to: "2030-02-28" })).toEqual([]);
  });

  it("isola os salões e só o proprietário acessa", async () => {
    await bookAndComplete(a, "10:00", 10000);
    const b = await seedBookable(db);
    const otherOwner: PanelActor = { tenantId: b.tenantId, userId: b.ownerId, role: "owner" };
    expect(await previewCommissions(db, otherOwner, PERIOD)).toEqual([]);
    await expect(closeCommission(db, otherOwner, { professionalId: a.proIds[0], from: PERIOD.from, to: PERIOD.to, paidMethod: null, note: null })).rejects.toBeInstanceOf(FinanceError);
    for (const role of ["reception", "staff"] as const) {
      await expect(previewCommissions(db, { ...owner, role }, PERIOD)).rejects.toThrow(/proprietário/);
      await expect(listClosings(db, { ...owner, role })).rejects.toThrow(/proprietário/);
    }
  });

  it("vale: valida valor e só apaga enquanto em aberto", async () => {
    await expect(createAdvance(db, owner, { professionalId: a.proIds[0], amountCents: 0, date: "2030-01-05", note: null })).rejects.toBeInstanceOf(FinanceError);
    await createAdvance(db, owner, { professionalId: a.proIds[0], amountCents: 500, date: "2030-01-05", note: null });
    const [adv] = await listOpenAdvances(db, owner);
    await deleteAdvance(db, owner, adv.id);
    await expect(deleteAdvance(db, owner, adv.id)).rejects.toBeInstanceOf(FinanceError);
  });
});

describe("regras de comissão", () => {
  it("lista e grava a porcentagem e as exceções; valida o intervalo; só proprietário", async () => {
    const { listCommissionRules, saveCommissionRule, parsePercent } = await import("@/server/finance/rules");
    const [first] = await listCommissionRules(db, owner);
    expect(first).toMatchObject({ professionalId: a.proIds[0], percent: 50 });
    await saveCommissionRule(db, owner, { professionalId: a.proIds[0], percent: "35", exceptions: { [a.serviceIds[0]]: "10" } });
    const [after] = await listCommissionRules(db, owner);
    expect(after.percent).toBe(35);
    expect(after.exceptions[0].percent).toBe(10);
    await saveCommissionRule(db, owner, { professionalId: a.proIds[0], percent: "", exceptions: { [a.serviceIds[0]]: "" } });
    const [cleared] = await listCommissionRules(db, owner);
    expect([cleared.percent, cleared.exceptions[0].percent]).toEqual([null, null]);
    expect(() => parsePercent("101")).toThrow(FinanceError);
    expect(() => parsePercent("-1")).toThrow(FinanceError);
    expect(() => parsePercent("12,5")).toThrow(FinanceError);
    expect(parsePercent("0")).toBe(0);
    await expect(saveCommissionRule(db, { ...owner, role: "reception" }, { professionalId: a.proIds[0], percent: 10, exceptions: {} })).rejects.toBeInstanceOf(FinanceError);
    const b = await seedBookable(db);
    await expect(saveCommissionRule(db, { tenantId: b.tenantId, userId: b.ownerId, role: "owner" }, { professionalId: a.proIds[0], percent: 10, exceptions: {} })).rejects.toBeInstanceOf(FinanceError);
  });
});
