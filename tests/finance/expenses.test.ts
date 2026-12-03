import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { bookings, customers, tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import { FinanceError, type FinanceActor } from "@/server/finance/closings";
import { createExpense, deleteExpense, listExpenses, monthRange, updateExpense } from "@/server/finance/expenses";
import { getFinanceSummary, previousMonth } from "@/server/finance/summary";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";
import { bookingValues } from "../helpers/agenda-fixtures";
import { createTestDb } from "../helpers/test-db";

let db: Db;
let a: PublicSeed;
let b: PublicSeed;
let owner: FinanceActor;
let reception: FinanceActor;

const input = (over: Partial<Parameters<typeof createExpense>[2]> = {}) => ({
  description: "Aluguel da sala",
  category: "rent",
  amountCents: 150000,
  date: "2030-01-05",
  note: null,
  ...over,
});

let phoneSeq = 0;
async function completed(seed: PublicSeed, startsAt: string, over: Partial<typeof bookings.$inferInsert> = {}) {
  const [c] = await db.insert(customers).values({ tenantId: seed.tenantId, name: "Cliente", phone: `1199999${String(++phoneSeq).padStart(4, "0")}` }).returning();
  const start = new Date(startsAt);
  await db.insert(bookings).values(
    bookingValues(seed.tenantId, seed.proIds[0], c.id, {
      startsAt: start,
      endsAt: new Date(start.getTime() + 1_800_000),
      blockedUntil: new Date(start.getTime() + 1_800_000),
      status: "completed",
      totalCents: 5000,
      ...over,
    }),
  );
}

beforeEach(async () => {
  db = await createTestDb();
  a = await seedBookable(db);
  b = await seedBookable(db);
  owner = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" };
  reception = { tenantId: a.tenantId, userId: a.ownerId, role: "reception" };
});

describe("despesas", () => {
  it("cria, lista (mais recente primeiro), edita e apaga", async () => {
    await createExpense(db, owner, input());
    await createExpense(db, owner, input({ description: "Luz", category: "utilities", amountCents: 20000, date: "2030-01-20" }));
    let list = await listExpenses(db, owner, "2030-01");
    expect(list.map((e) => e.description)).toEqual(["Luz", "Aluguel da sala"]);
    await updateExpense(db, owner, list[0].id, input({ description: "Luz e água", category: "utilities", amountCents: 25000, date: "2030-01-20" }));
    list = await listExpenses(db, owner, "2030-01");
    expect(list[0]).toMatchObject({ description: "Luz e água", amountCents: 25000 });
    await deleteExpense(db, owner, list[0].id);
    expect(await listExpenses(db, owner, "2030-01")).toHaveLength(1);
  });

  it("só considera o mês pedido, inclusive o primeiro e o último dia", async () => {
    for (const date of ["2029-12-31", "2030-01-01", "2030-01-31", "2030-02-01"]) await createExpense(db, owner, input({ date, description: date }));
    expect((await listExpenses(db, owner, "2030-01")).map((e) => e.description).sort()).toEqual(["2030-01-01", "2030-01-31"]);
  });

  it("valida descrição, categoria, valor e data", async () => {
    for (const bad of [
      input({ description: "   " }),
      input({ description: "x".repeat(121) }),
      input({ category: "viagem" }),
      input({ amountCents: 0 }),
      input({ amountCents: -5 }),
      input({ amountCents: 10.5 }),
      input({ amountCents: 100_000_001 }),
      input({ date: "30/01/2030" }),
      input({ date: "2030-02-31" }),
    ]) {
      await expect(createExpense(db, owner, bad)).rejects.toBeInstanceOf(FinanceError);
    }
    expect(await listExpenses(db, owner, "2030-01")).toHaveLength(0);
  });

  it("só o proprietário mexe nas despesas", async () => {
    await expect(createExpense(db, reception, input())).rejects.toBeInstanceOf(FinanceError);
    await expect(listExpenses(db, reception, "2030-01")).rejects.toBeInstanceOf(FinanceError);
    await expect(getFinanceSummary(db, reception, "2030-01")).rejects.toBeInstanceOf(FinanceError);
  });

  it("isola os estabelecimentos: não lista, edita nem apaga despesa de outro", async () => {
    await createExpense(db, owner, input());
    const other: FinanceActor = { tenantId: b.tenantId, userId: b.ownerId, role: "owner" };
    expect(await listExpenses(db, other, "2030-01")).toHaveLength(0);
    const [mine] = await listExpenses(db, owner, "2030-01");
    await expect(updateExpense(db, other, mine.id, input())).rejects.toBeInstanceOf(FinanceError);
    await expect(deleteExpense(db, other, mine.id)).rejects.toBeInstanceOf(FinanceError);
    expect(await listExpenses(db, owner, "2030-01")).toHaveLength(1);
  });

  it("mês inválido é recusado", () => {
    expect(() => monthRange("2030-13")).toThrow(FinanceError);
    expect(() => monthRange("2030")).toThrow(FinanceError);
    expect(monthRange("2030-02")).toEqual({ from: "2030-02-01", to: "2030-02-28" });
    expect(previousMonth("2030-01")).toBe("2029-12");
  });
});

describe("resumo financeiro", () => {
  it("receita − comissões − despesas, com formas de pagamento e 'não informado'", async () => {
    await completed(a, "2030-01-10T13:00:00Z", { chargedCents: 8000, paymentMethod: "pix", commissionCents: 3200 });
    await completed(a, "2030-01-11T13:00:00Z", { chargedCents: 4000, paymentMethod: "cash", commissionCents: 1600 });
    await completed(a, "2030-01-12T13:00:00Z", { totalCents: 5000 }); // sem valor cobrado nem forma: usa o total
    await createExpense(db, owner, input({ amountCents: 10000 }));
    await createExpense(db, owner, input({ description: "Luz", category: "utilities", amountCents: 2000, date: "2030-01-15" }));
    const { current } = await getFinanceSummary(db, owner, "2030-01");
    expect(current.revenueCents).toBe(17000);
    expect(current.completedCount).toBe(3);
    expect(current.commissionCents).toBe(4800);
    expect(current.uncalculatedCount).toBe(1);
    expect(current.expensesCents).toBe(12000);
    expect(current.resultCents).toBe(17000 - 4800 - 12000);
    expect(current.byMethod.reduce((n, m) => n + m.cents, 0)).toBe(current.revenueCents);
    expect(current.byMethod.find((m) => m.method === null)).toMatchObject({ cents: 5000, count: 1 });
    expect(current.byCategory.reduce((n, c) => n + c.cents, 0)).toBe(current.expensesCents);
  });

  it("ignora não atendidos e usa o fuso do estabelecimento na virada do mês", async () => {
    const [t] = await db.select({ tz: tenants.timezone }).from(tenants).where(eq(tenants.id, a.tenantId));
    expect(t.tz).toBe("America/Sao_Paulo");
    await completed(a, "2030-02-01T01:30:00Z", { chargedCents: 7000 }); // 31/01 22h30 em São Paulo
    await completed(a, "2030-02-01T04:00:00Z", { chargedCents: 3000 }); // 01/02 01h em São Paulo
    await completed(a, "2030-01-20T13:00:00Z", { status: "confirmed", chargedCents: 9999 });
    const jan = (await getFinanceSummary(db, owner, "2030-01")).current;
    const feb = (await getFinanceSummary(db, owner, "2030-02")).current;
    expect(jan.revenueCents).toBe(7000);
    expect(feb.revenueCents).toBe(3000);
    expect((await getFinanceSummary(db, owner, "2030-02")).previous.revenueCents).toBe(7000);
  });

  it("mês só com despesas dá resultado negativo; mês sem nada dá zeros", async () => {
    await createExpense(db, owner, input({ amountCents: 9000 }));
    const s = await getFinanceSummary(db, owner, "2030-01");
    expect(s.current).toMatchObject({ revenueCents: 0, commissionCents: 0, expensesCents: 9000, resultCents: -9000, byMethod: [] });
    const empty = (await getFinanceSummary(db, owner, "2031-06")).current;
    expect(empty).toMatchObject({ revenueCents: 0, expensesCents: 0, resultCents: 0, completedCount: 0, byCategory: [] });
  });

  it("não mistura dados de outro estabelecimento", async () => {
    await completed(b, "2030-01-10T13:00:00Z", { chargedCents: 99999 });
    await createExpense(db, { tenantId: b.tenantId, userId: b.ownerId, role: "owner" }, input({ amountCents: 55555 }));
    const s = (await getFinanceSummary(db, owner, "2030-01")).current;
    expect(s.revenueCents).toBe(0);
    expect(s.expensesCents).toBe(0);
  });
});
