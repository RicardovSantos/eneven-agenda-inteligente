import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { bookings, commissionClosings, professionals } from "@/db/schema";
import { createBooking } from "@/server/agenda/bookings";
import { completeBooking } from "@/server/agenda/panel-ops";
import { closeCommission, previewCommissions } from "@/server/finance/closings";
import { saveFinanceFlags } from "@/server/finance/settings";
import { seedBookable } from "../helpers/public-fixtures";
import { connectPg } from "./pg-db";

const pg = connectPg();
const { db } = pg;
const NOW = new Date("2030-01-01T12:00:00.000Z");

beforeEach(async () => {
  await pg.truncate();
});
afterAll(async () => {
  await pg.close();
});

describe("fechamento de comissão (PostgreSQL real)", () => {
  it("dois fechamentos simultâneos do mesmo período: só um vale e cada reserva entra em um único fechamento", async () => {
    const a = await seedBookable(db);
    const owner = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" as const };
    await saveFinanceFlags(db, a.tenantId, { paymentsEnabled: true, commissionsEnabled: true });
    await db.update(professionals).set({ commissionPercent: 50 }).where(eq(professionals.id, a.proIds[0]));
    const ids: string[] = [];
    for (const hhmm of ["10:00", "11:00", "12:00"]) {
      const { bookingId } = await createBooking(
        db,
        a.tenantId,
        {
          serviceIds: [a.serviceIds[0]],
          professionalId: a.proIds[0],
          startsAt: new Date(`2030-01-07T${hhmm}:00.000-03:00`),
          customer: { name: "Ana", phone: "(11) 98765-4321" },
          source: "panel",
        },
        NOW,
      );
      await completeBooking(db, owner, bookingId, { chargedCents: 10000, paymentMethod: "pix" });
      ids.push(bookingId);
    }
    const input = { professionalId: a.proIds[0], from: "2030-01-01", to: "2030-01-31", paidMethod: null, note: null };

    const results = await Promise.allSettled([closeCommission(db, owner, input), closeCommission(db, owner, input)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);

    const closings = await db.select().from(commissionClosings);
    expect(closings).toHaveLength(1);
    expect(closings[0]).toMatchObject({ bookingsCount: 3, commissionCents: 15000, netCents: 15000 });
    const rows = await db.select({ closing: bookings.commissionClosingId }).from(bookings);
    expect(new Set(rows.map((r) => r.closing))).toEqual(new Set([closings[0].id]));
    expect(await previewCommissions(db, owner, { from: "2030-01-01", to: "2030-01-31" })).toEqual([]);
  });
});
