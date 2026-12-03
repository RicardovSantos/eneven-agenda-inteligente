import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { bookings, professionalServices, professionals } from "@/db/schema";
import type { Db } from "@/db/types";
import { BookingError, createBooking } from "@/server/agenda/bookings";
import { completeBooking, undoBookingStatus, type PanelActor } from "@/server/agenda/panel-ops";
import { saveFinanceFlags } from "@/server/finance/settings";
import { createTestDb } from "../helpers/test-db";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";

const NOW = new Date("2030-01-01T12:00:00.000Z");
let db: Db;
let a: PublicSeed;
let owner: PanelActor;

async function book(hhmm = "10:00") {
  const { bookingId } = await createBooking(
    db,
    a.tenantId,
    {
      serviceIds: [a.serviceIds[0]],
      professionalId: a.proIds[0],
      startsAt: new Date(`2030-01-07T${hhmm}:00.000-03:00`),
      customer: { name: "Ana Souza", phone: "(11) 98765-4321" },
      source: "panel",
    },
    NOW,
  );
  return bookingId;
}

const row = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0];

beforeEach(async () => {
  db = await createTestDb();
  a = await seedBookable(db);
  owner = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" };
});

describe("Atendido com módulos financeiros", () => {
  it("desligado: um toque, sem valor, forma de pagamento nem comissão (como antes)", async () => {
    const id = await book();
    await completeBooking(db, owner, id, { chargedCents: 1, paymentMethod: "pix" });
    const b = await row(id);
    expect(b.status).toBe("completed");
    expect(b.chargedCents).toBeNull();
    expect(b.paymentMethod).toBeNull();
    expect(b.commissionCents).toBeNull();
    expect(b.completedAt).not.toBeNull();
  });

  it("só pagamentos: grava valor e forma, sem comissão", async () => {
    await saveFinanceFlags(db, a.tenantId, { paymentsEnabled: true, commissionsEnabled: false });
    const id = await book();
    await completeBooking(db, owner, id, { chargedCents: 4000, paymentMethod: "pix" });
    const b = await row(id);
    expect(b.chargedCents).toBe(4000);
    expect(b.paymentMethod).toBe("pix");
    expect(b.commissionCents).toBeNull();
  });

  it("comissões: calcula com a porcentagem do profissional sobre o valor cobrado e guarda a foto", async () => {
    await saveFinanceFlags(db, a.tenantId, { paymentsEnabled: false, commissionsEnabled: true });
    await db.update(professionals).set({ commissionPercent: 40 }).where(eq(professionals.id, a.proIds[0]));
    const id = await book();
    const total = (await row(id)).totalCents;
    await completeBooking(db, owner, id, { chargedCents: total * 2, paymentMethod: "cash" });
    expect((await row(id)).commissionCents).toBe(Math.round(total * 2 * 0.4));
    // Mudar a porcentagem depois não mexe no que já foi calculado.
    await db.update(professionals).set({ commissionPercent: 90 }).where(eq(professionals.id, a.proIds[0]));
    expect((await row(id)).commissionCents).toBe(Math.round(total * 2 * 0.4));
  });

  it("a exceção por serviço vence a do profissional", async () => {
    await saveFinanceFlags(db, a.tenantId, { paymentsEnabled: true, commissionsEnabled: true });
    await db.update(professionals).set({ commissionPercent: 40 }).where(eq(professionals.id, a.proIds[0]));
    await db
      .update(professionalServices)
      .set({ commissionPercent: 10 })
      .where(and(eq(professionalServices.professionalId, a.proIds[0]), eq(professionalServices.serviceId, a.serviceIds[0])));
    const id = await book();
    const total = (await row(id)).totalCents;
    await completeBooking(db, owner, id, { chargedCents: null, paymentMethod: null });
    expect((await row(id)).commissionCents).toBe(Math.round(total * 0.1));
  });

  it("desfazer limpa cobrança e comissão; fechado em comissão, bloqueia", async () => {
    await saveFinanceFlags(db, a.tenantId, { paymentsEnabled: true, commissionsEnabled: true });
    await db.update(professionals).set({ commissionPercent: 50 }).where(eq(professionals.id, a.proIds[0]));
    const id = await book();
    await completeBooking(db, owner, id, { chargedCents: 3000, paymentMethod: "pix" });
    await undoBookingStatus(db, owner, id);
    const undone = await row(id);
    expect(undone.status).toBe("scheduled");
    expect([undone.chargedCents, undone.paymentMethod, undone.commissionCents, undone.completedAt]).toEqual([null, null, null, null]);

    await completeBooking(db, owner, id, { chargedCents: 3000, paymentMethod: "pix" });
    const { commissionClosings, bookings: b } = await import("@/db/schema");
    const [closing] = await db
      .insert(commissionClosings)
      .values({ tenantId: a.tenantId, professionalId: a.proIds[0], periodStart: "2030-01-01", periodEnd: "2030-01-31", bookingsCount: 1, grossCents: 3000, commissionCents: 1500, netCents: 1500 })
      .returning();
    await db.update(b).set({ commissionClosingId: closing.id }).where(eq(b.id, id));
    await expect(undoBookingStatus(db, owner, id)).rejects.toMatchObject({ code: "commission_closed" });
    expect((await row(id)).status).toBe("completed");
    expect(BookingError).toBeDefined();
  });
});

describe("saveFinanceFlags", () => {
  it("ligar comissões liga também o pedido de valor", async () => {
    expect(await saveFinanceFlags(db, a.tenantId, { paymentsEnabled: false, commissionsEnabled: true })).toEqual({ paymentsEnabled: true, commissionsEnabled: true, expensesEnabled: false });
  });
});

describe("exceções de comissão e o cadastro do profissional", () => {
  it("salvar o profissional (que refaz os vínculos com serviços) não apaga a exceção de comissão", async () => {
    const { saveProfessional } = await import("@/server/catalog");
    const { emptyWeek } = await import("@/lib/weekly-hours");
    await db
      .update(professionalServices)
      .set({ commissionPercent: 25 })
      .where(and(eq(professionalServices.professionalId, a.proIds[0]), eq(professionalServices.serviceId, a.serviceIds[0])));
    await saveProfessional(db, a.tenantId, {
      id: a.proIds[0],
      name: "Bia",
      color: "#B4237A",
      active: true,
      serviceIds: [a.serviceIds[0]],
      hours: { ...emptyWeek(), 1: [{ start: "09:00", end: "12:00" }] },
    });
    const [link] = await db
      .select()
      .from(professionalServices)
      .where(and(eq(professionalServices.professionalId, a.proIds[0]), eq(professionalServices.serviceId, a.serviceIds[0])));
    expect(link.commissionPercent).toBe(25);
  });
});
