import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { bookings, customers, invitations, memberships, tenantLogos, users, whatsappMessages } from "@/db/schema";
import { exportTenantAgenda } from "@/server/export/agenda";
import { seedBooking, seedTenant } from "../helpers/agenda-fixtures";
import { createTestDb } from "../helpers/test-db";

const state = vi.hoisted(() => ({ db: undefined as unknown, session: undefined as unknown }));
vi.mock("@/db/client", () => ({ getDb: async () => state.db }));
vi.mock("@/server/auth/guard", () => ({ getCurrentSession: async () => state.session }));
import { GET } from "@/app/api/painel/exportar-agenda/route";

it("exporta apenas os dados do dono, sem tokens ou dados de outro estabelecimento", async () => {
  const db = await createTestDb(); state.db = db;
  const a = await seedTenant(db); const b = await seedTenant(db);
  const [owner] = await db.insert(users).values({ name: "Dona", email: "owner@example.com" }).returning();
  const [outsider] = await db.insert(users).values({ name: "Outra dona", email: "other@example.com" }).returning();
  await db.insert(memberships).values({ userId: owner.id, tenantId: a.id, role: "owner" });
  await db.insert(memberships).values({ userId: outsider.id, tenantId: b.id, role: "owner" });
  await db.insert(tenantLogos).values({ tenantId: a.id, mime: "image/png", data: Buffer.from("logo-ficticia") });
  await db.insert(invitations).values({ tenantId: a.id, name: "Convidada", email: "invite@example.com", role: "staff", tokenHash: "convite-secreto", expiresAt: new Date("2030-01-01T00:00:00Z") });
  await db.insert(whatsappMessages).values({ tenantId: b.id, recipientPhone: "5511000000000", recipientName: "outra-pessoa" });
  const bookingA = await seedBooking(db, a.id);
  await seedBooking(db, b.id);
  await db.update(bookings).set({ manageTokenHash: "segredo-nao-exportar" }).where(eq(bookings.id, bookingA.id));
  const data = await exportTenantAgenda(db, { userId: owner.id, tenantId: a.id });
  expect(data.bookings).toHaveLength(1);
  expect(data.bookings[0].id).toBe(bookingA.id);
  expect(JSON.stringify(data)).not.toContain("segredo-nao-exportar");
  expect(JSON.stringify(data)).not.toContain("other@example.com");
  expect(JSON.stringify(data)).not.toContain("convite-secreto");
  expect(JSON.stringify(data)).not.toContain("outra-pessoa");
  expect(data.logo?.base64).toBe(Buffer.from("logo-ficticia").toString("base64"));
  await expect(exportTenantAgenda(db, { userId: owner.id, tenantId: b.id })).rejects.toThrow("Acesso indisponível");
  state.session = { userId: owner.id, tenantId: a.id, role: "staff", support: false };
  expect((await GET()).status).toBe(403);
  state.session = { userId: owner.id, tenantId: a.id, role: "owner", support: true };
  expect((await GET()).status).toBe(403);
  state.session = { userId: owner.id, tenantId: a.id, role: "owner", support: false };
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("content-disposition")).toContain("attachment");
});

it("a exportação inclui o aniversário (dia e mês) dos clientes", async () => {
  const db = await createTestDb(); state.db = db;
  const a = await seedTenant(db);
  const [owner] = await db.insert(users).values({ name: "Dona", email: "dona-aniv@example.com" }).returning();
  await db.insert(memberships).values({ userId: owner.id, tenantId: a.id, role: "owner" });
  await db.insert(customers).values({ tenantId: a.id, name: "Ana", phone: "5511900000001", birthDay: 15, birthMonth: 3 });
  const data = await exportTenantAgenda(db, { userId: owner.id, tenantId: a.id });
  expect(data.customers).toEqual([expect.objectContaining({ name: "Ana", birthDay: 15, birthMonth: 3 })]);
});
