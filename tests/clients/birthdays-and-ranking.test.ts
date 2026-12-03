import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { bookings, customers } from "@/db/schema";
import type { Db } from "@/db/types";
import type { PanelActor } from "@/server/agenda/panel-ops";
import { ClientError, createClient, getClientProfile, listBirthdays, listTopClients, updateClient } from "@/server/clients";
import { bookingValues } from "../helpers/agenda-fixtures";
import { createTestDb } from "../helpers/test-db";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";

// 01/06/2030, 09h em São Paulo.
const NOW = new Date("2030-06-01T12:00:00.000Z");
const day = (n: number, hour = 13) => {
  const d = new Date(NOW);
  d.setUTCDate(d.getUTCDate() + n);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
};

let db: Db;
let a: PublicSeed;
let owner: PanelActor;
let reception: PanelActor;
let staff: PanelActor;

async function addCustomer(name: string, phone: string, birth?: [number, number], tenantId = a.tenantId) {
  const [c] = await db
    .insert(customers)
    .values({ tenantId, name, phone, birthDay: birth?.[0] ?? null, birthMonth: birth?.[1] ?? null })
    .returning();
  return c;
}

async function addBooking(
  seed: PublicSeed,
  customerId: string,
  startsAt: Date,
  status: (typeof bookings.$inferInsert)["status"],
  totalCents = 5000,
) {
  const end = new Date(startsAt.getTime() + 30 * 60_000);
  await db.insert(bookings).values(
    bookingValues(seed.tenantId, seed.proIds[0], customerId, {
      startsAt,
      endsAt: end,
      blockedUntil: end,
      status,
      totalCents,
    }),
  );
}

beforeEach(async () => {
  db = await createTestDb();
  a = await seedBookable(db, { pros: 2 });
  owner = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" };
  reception = { ...owner, role: "reception" };
  staff = { ...owner, role: "staff" };
});

describe("aniversário no cadastro", () => {
  it("cria e edita com dia e mês; atualizar sem informar o aniversário mantém o que estava salvo", async () => {
    const { id } = await createClient(db, owner, { name: "Ana", phone: "11981234321", birthDay: 15, birthMonth: 3 });
    expect(await db.select().from(customers).where(eq(customers.id, id))).toMatchObject([{ birthDay: 15, birthMonth: 3 }]);

    await updateClient(db, owner, id, { name: "Ana S.", phone: "11981234321" });
    const [kept] = await db.select().from(customers).where(eq(customers.id, id));
    expect(kept).toMatchObject({ name: "Ana S.", birthDay: 15, birthMonth: 3 });

    await updateClient(db, owner, id, { name: "Ana S.", phone: "11981234321", birthDay: null, birthMonth: null });
    const [cleared] = await db.select().from(customers).where(eq(customers.id, id));
    expect(cleared).toMatchObject({ birthDay: null, birthMonth: null });
  });

  it("recusa só o dia, só o mês e datas que não existem (30/02)", async () => {
    for (const birth of [
      { birthDay: 10, birthMonth: null },
      { birthDay: null, birthMonth: 5 },
      { birthDay: 30, birthMonth: 2 },
      { birthDay: 31, birthMonth: 4 },
    ]) {
      const err = await createClient(db, owner, { name: "X", phone: "11981234321", ...birth }).catch((e) => e);
      expect(err).toBeInstanceOf(ClientError);
      expect(err).toMatchObject({ code: "validation", fieldErrors: { birthday: expect.any(String) } });
    }
  });

  it("o banco recusa dia sem mês, mês sem dia e valores fora do calendário", async () => {
    for (const birth of [
      { birthDay: 10, birthMonth: null },
      { birthDay: null, birthMonth: 5 },
      { birthDay: 32, birthMonth: 1 },
      { birthDay: 1, birthMonth: 13 },
    ]) {
      await expect(
        db.insert(customers).values({ tenantId: a.tenantId, name: "X", phone: "5511900000555", ...birth }),
      ).rejects.toThrow();
    }
  });

  it("a ficha do cliente traz o aniversário", async () => {
    const c = await addCustomer("Bia", "5511955550000", [1, 12]);
    const profile = await getClientProfile(db, owner, c.id, { now: NOW });
    expect(profile).toMatchObject({ birthDay: 1, birthMonth: 12 });
  });
});

describe("listBirthdays", () => {
  beforeEach(async () => {
    await addCustomer("Hoje", "5511900000001", [1, 6]);
    await addCustomer("Daqui 3 dias", "5511900000002", [4, 6]);
    await addCustomer("Já passou no mês", "5511900000003", [1, 6]); // mesmo dia de "Hoje", só para ordenar por nome
    await addCustomer("Fim do mês", "5511900000004", [30, 6]);
    await addCustomer("Mês que vem", "5511900000005", [10, 7]);
    await addCustomer("Sem data", "5511900000006");
  });

  it("today, week e month respeitam as janelas e ordenam do mais próximo", async () => {
    const names = async (window: "today" | "week" | "month") =>
      (await listBirthdays(db, owner, { window, now: NOW })).items.map((i) => i.name);
    expect(await names("today")).toEqual(["Hoje", "Já passou no mês"]);
    expect(await names("week")).toEqual(["Hoje", "Já passou no mês", "Daqui 3 dias"]);
    expect(await names("month")).toEqual(["Hoje", "Já passou no mês", "Daqui 3 dias", "Fim do mês"]);
  });

  it("devolve dias até o aniversário e o nome do estabelecimento", async () => {
    const { items, business } = await listBirthdays(db, reception, { window: "week", now: NOW });
    expect(items.find((i) => i.name === "Daqui 3 dias")).toMatchObject({ daysUntil: 3, birthDay: 4, birthMonth: 6 });
    expect(business).toBe("Studio Defendi");
  });

  it("usa o dia local do estabelecimento, não o do servidor", async () => {
    // 02/06 02:30 UTC ainda é 01/06 23:30 em São Paulo: "hoje" continua sendo dia 1.
    const lateNight = new Date("2030-06-02T02:30:00.000Z");
    const { items } = await listBirthdays(db, owner, { window: "today", now: lateNight });
    expect(items.map((i) => i.name)).toEqual(["Hoje", "Já passou no mês"]);
  });

  it("não mistura clientes de outro estabelecimento", async () => {
    const b = await seedBookable(db, { pros: 1 });
    await addCustomer("Do outro salão", "5511900000099", [1, 6], b.tenantId);
    const { items } = await listBirthdays(db, owner, { window: "today", now: NOW });
    expect(items.map((i) => i.name)).not.toContain("Do outro salão");
  });

  it("profissional não recebe a lista", async () => {
    await expect(listBirthdays(db, staff, { window: "week", now: NOW })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("listTopClients", () => {
  it("conta só atendidos e ordena por gasto, com ticket médio e última visita", async () => {
    const ana = await addCustomer("Ana", "5511900000001");
    const bia = await addCustomer("Bia", "5511900000002");
    const cris = await addCustomer("Cris", "5511900000003");
    await addBooking(a, ana.id, day(-10), "completed", 8000);
    await addBooking(a, ana.id, day(-30), "completed", 4000);
    await addBooking(a, ana.id, day(-5), "no_show", 9999);
    await addBooking(a, bia.id, day(-8), "completed", 20000);
    await addBooking(a, bia.id, day(-2), "canceled", 9999);
    await addBooking(a, cris.id, day(3), "scheduled", 9999);

    const rows = await listTopClients(db, owner, { period: "all", sort: "total", now: NOW });
    expect(rows.map((r) => r.name)).toEqual(["Bia", "Ana"]);
    expect(rows[0]).toMatchObject({ visits: 1, totalCents: 20000, averageTicketCents: 20000, lastVisitAt: day(-8) });
    expect(rows[1]).toMatchObject({ visits: 2, totalCents: 12000, averageTicketCents: 6000, lastVisitAt: day(-10) });
  });

  it("ordena por visitas quando pedido", async () => {
    const ana = await addCustomer("Ana", "5511900000001");
    const bia = await addCustomer("Bia", "5511900000002");
    await addBooking(a, ana.id, day(-10), "completed", 1000);
    await addBooking(a, ana.id, day(-20), "completed", 1000);
    await addBooking(a, bia.id, day(-8), "completed", 50000);
    const rows = await listTopClients(db, owner, { period: "all", sort: "visits", now: NOW });
    expect(rows.map((r) => r.name)).toEqual(["Ana", "Bia"]);
  });

  it("filtra por período (90 dias e 12 meses)", async () => {
    const ana = await addCustomer("Ana", "5511900000001");
    const bia = await addCustomer("Bia", "5511900000002");
    await addBooking(a, ana.id, day(-30), "completed", 1000);
    await addBooking(a, bia.id, day(-200), "completed", 1000);
    const names = async (period: "90d" | "12m" | "all") =>
      (await listTopClients(db, owner, { period, sort: "total", now: NOW })).map((r) => r.name).sort();
    expect(await names("90d")).toEqual(["Ana"]);
    expect(await names("12m")).toEqual(["Ana", "Bia"]);
    expect(await names("all")).toEqual(["Ana", "Bia"]);
  });

  it("isola por estabelecimento e bloqueia o profissional", async () => {
    const ana = await addCustomer("Ana", "5511900000001");
    await addBooking(a, ana.id, day(-10), "completed", 1000);
    const b = await seedBookable(db, { pros: 1 });
    const other = await addCustomer("Outra", "5511900000077", undefined, b.tenantId);
    await addBooking(b, other.id, day(-10), "completed", 99999);

    const rows = await listTopClients(db, owner, { period: "all", sort: "total", now: NOW });
    expect(rows.map((r) => r.name)).toEqual(["Ana"]);
    await expect(listTopClients(db, staff, { period: "all", sort: "total", now: NOW })).rejects.toMatchObject({
      code: "forbidden",
    });
  });
});
