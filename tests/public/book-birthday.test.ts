import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { customers } from "@/db/schema";
import type { Db } from "@/db/types";
import { bookPublic } from "@/server/public/booking";
import { resetRateLimitsForTests } from "@/server/security/limits";
import { createTestDb } from "../helpers/test-db";
import { seedBookable, type PublicSeed } from "../helpers/public-fixtures";

const NOW = new Date("2030-01-01T12:00:00.000Z");
const MONDAY_10 = new Date("2030-01-07T10:00:00.000-03:00");
const MONDAY_11 = new Date("2030-01-07T11:00:00.000-03:00");

let db: Db;
let seed: PublicSeed;

beforeEach(async () => {
  resetRateLimitsForTests();
  db = await createTestDb();
  seed = await seedBookable(db, { slug: "studio", pros: 2 });
});

const input = (over: Record<string, unknown> = {}) => ({
  serviceIds: [seed.serviceIds[0]],
  professionalId: "any",
  startsAt: MONDAY_10.toISOString(),
  name: "Paula Souza",
  phone: "(11) 98765-4321",
  email: "",
  consent: true,
  ...over,
});
const book = (over: Record<string, unknown> = {}) => bookPublic(db, "studio", input(over), { ip: "1.1.1.1", now: NOW });
const rows = () => db.select().from(customers).where(eq(customers.tenantId, seed.tenantId));

describe("aniversário no agendamento público", () => {
  it("cliente novo: guarda dia e mês informados", async () => {
    expect((await book({ birthDay: 15, birthMonth: 3 })).ok).toBe(true);
    expect(await rows()).toMatchObject([{ name: "Paula Souza", birthDay: 15, birthMonth: 3 }]);
  });

  it("é opcional: sem aniversário o agendamento continua funcionando", async () => {
    expect((await book()).ok).toBe(true);
    expect((await book({ startsAt: MONDAY_11.toISOString(), birthDay: null, birthMonth: null, phone: "(11) 97777-0000" })).ok).toBe(true);
    expect((await rows()).map((r) => [r.birthDay, r.birthMonth])).toEqual([[null, null], [null, null]]);
  });

  it("recusa só o dia, só o mês e data que não existe, apontando o campo", async () => {
    for (const birth of [
      { birthDay: 10, birthMonth: null },
      { birthDay: null, birthMonth: 5 },
      { birthDay: 31, birthMonth: 2 },
    ]) {
      const result = await book(birth);
      expect(result).toMatchObject({ ok: false, code: "validation", fieldErrors: { birthday: expect.any(String) } });
    }
    expect(await rows()).toHaveLength(0);
  });

  it("cliente que já existe: completa o aniversário vazio, mas não sobrescreve um já cadastrado", async () => {
    const [existing] = await db.insert(customers).values({ tenantId: seed.tenantId, name: "Paula", phone: "5511987654321" }).returning();
    expect((await book({ birthDay: 20, birthMonth: 8 })).ok).toBe(true);
    expect((await rows()).find((r) => r.id === existing.id)).toMatchObject({ birthDay: 20, birthMonth: 8 });

    // Segundo agendamento, com outra data digitada: o que o salão já tem fica.
    expect((await book({ startsAt: MONDAY_11.toISOString(), birthDay: 1, birthMonth: 1 })).ok).toBe(true);
    expect((await rows()).find((r) => r.id === existing.id)).toMatchObject({ birthDay: 20, birthMonth: 8 });
  });
});
