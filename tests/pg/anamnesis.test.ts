import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { customers } from "@/db/schema";
import { STARTER_FIELDS } from "@/lib/anamnesis";
import { AnamnesisError, getAnamnesis, getAnamnesisConfig, saveAnamnesis, saveAnamnesisConfig } from "@/server/anamnesis";
import { seedBookable } from "../helpers/public-fixtures";
import { connectPg } from "./pg-db";

const pg = connectPg();
const { db } = pg;

beforeEach(async () => {
  await pg.truncate();
});
afterAll(async () => {
  await pg.close();
});

describe("ficha de anamnese (PostgreSQL real, com RLS)", () => {
  it("grava, lê e isola por estabelecimento; duas gravações simultâneas deixam uma única ficha", async () => {
    const a = await seedBookable(db);
    const b = await seedBookable(db);
    const ownerA = { tenantId: a.tenantId, userId: a.ownerId, role: "owner" as const };
    const ownerB = { tenantId: b.tenantId, userId: b.ownerId, role: "owner" as const };
    const [client] = await db.insert(customers).values({ tenantId: a.tenantId, name: "Marina", phone: "11911112222" }).returning();
    await saveAnamnesisConfig(db, ownerA, { enabled: true, fields: STARTER_FIELDS });
    await saveAnamnesisConfig(db, ownerB, { enabled: true, fields: STARTER_FIELDS });

    const input = { answers: { alergias: { value: "yes", detail: "Látex" } }, consent: true };
    const results = await Promise.allSettled([saveAnamnesis(db, ownerA, client.id, input), saveAnamnesis(db, ownerA, client.id, input)]);
    // Uma pode perder a corrida pela unicidade (erro de banco); nunca duas fichas.
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect((await getAnamnesis(db, ownerA, client.id)).record?.answers).toHaveLength(1);

    await expect(getAnamnesis(db, ownerB, client.id)).rejects.toBeInstanceOf(AnamnesisError);
    expect((await getAnamnesisConfig(db, b.tenantId)).enabled).toBe(true);
  });
});
