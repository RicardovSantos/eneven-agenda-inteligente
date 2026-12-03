import { and, asc, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import {
  bookings,
  commissionAdvances,
  commissionClosings,
  professionals,
  tenants,
} from "@/db/schema";
import type { Db } from "@/db/types";
import { withTenant, type TenantTx } from "@/server/tenant-db";
import { commissionForBooking, PAYMENT_METHODS, type PaymentMethod } from "./snapshot";

export class FinanceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinanceError";
  }
}

export type FinanceActor = { tenantId: string; userId: string; role: "owner" | "reception" | "staff" };

/** Comissões mexem com dinheiro de terceiros: só o proprietário. */
function assertOwner(actor: FinanceActor) {
  if (actor.role !== "owner") throw new FinanceError("Só o proprietário acessa as comissões.");
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
function assertPeriod(from: string, to: string) {
  if (!DAY.test(from) || !DAY.test(to) || from > to) throw new FinanceError("Período inválido.");
}

async function timezoneOf(tx: TenantTx, tenantId: string): Promise<string> {
  const [row] = await tx.select({ timezone: tenants.timezone }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  return row?.timezone ?? "America/Sao_Paulo";
}

/** Reservas atendidas do período (dia local do salão) e ainda fora de qualquer fechamento. */
function openCompleted(tenantId: string, timezone: string, from: string, to: string, professionalId?: string) {
  const day = sql`(${bookings.startsAt} at time zone ${timezone}::text)::date`;
  return and(
    eq(bookings.tenantId, tenantId),
    eq(bookings.status, "completed"),
    isNull(bookings.commissionClosingId),
    sql`${day} >= ${from}::date`,
    sql`${day} <= ${to}::date`,
    professionalId ? eq(bookings.professionalId, professionalId) : undefined,
  );
}

const valueCents = sql<number>`coalesce(${bookings.chargedCents}, ${bookings.totalCents})`;

export type CommissionRow = {
  professionalId: string;
  name: string;
  bookingsCount: number;
  grossCents: number;
  commissionCents: number;
  /** Atendidos do período sem comissão calculada (ex.: antes de ligar o módulo). */
  uncalculated: number;
  advancesCents: number;
  /** Comissão menos vales em aberto (pode ficar negativo: nesse caso o fechamento é bloqueado). */
  netCents: number;
};

export async function previewCommissions(
  db: Db,
  actor: FinanceActor,
  period: { from: string; to: string },
): Promise<CommissionRow[]> {
  assertOwner(actor);
  assertPeriod(period.from, period.to);
  return withTenant(db, actor.tenantId, async (tx) => {
    const tz = await timezoneOf(tx, actor.tenantId);
    const pros = await tx
      .select({ id: professionals.id, name: professionals.name })
      .from(professionals)
      .where(eq(professionals.tenantId, actor.tenantId))
      .orderBy(asc(professionals.name));
    const sums = await tx
      .select({
        professionalId: bookings.professionalId,
        count: sql<number>`count(*) filter (where ${bookings.commissionCents} is not null)`.mapWith(Number),
        gross: sql<number>`coalesce(sum(${valueCents}) filter (where ${bookings.commissionCents} is not null), 0)`.mapWith(Number),
        commission: sql<number>`coalesce(sum(${bookings.commissionCents}), 0)`.mapWith(Number),
        uncalculated: sql<number>`count(*) filter (where ${bookings.commissionCents} is null)`.mapWith(Number),
      })
      .from(bookings)
      .where(openCompleted(actor.tenantId, tz, period.from, period.to))
      .groupBy(bookings.professionalId);
    const advances = await tx
      .select({
        professionalId: commissionAdvances.professionalId,
        total: sql<number>`coalesce(sum(${commissionAdvances.amountCents}), 0)`.mapWith(Number),
      })
      .from(commissionAdvances)
      .where(and(eq(commissionAdvances.tenantId, actor.tenantId), isNull(commissionAdvances.closingId), lte(commissionAdvances.date, period.to)))
      .groupBy(commissionAdvances.professionalId);
    const sumBy = new Map(sums.map((s) => [s.professionalId, s]));
    const advBy = new Map(advances.map((a) => [a.professionalId, a.total]));
    return pros
      .map((p) => {
        const s = sumBy.get(p.id);
        const adv = advBy.get(p.id) ?? 0;
        const commission = s?.commission ?? 0;
        return {
          professionalId: p.id,
          name: p.name,
          bookingsCount: s?.count ?? 0,
          grossCents: s?.gross ?? 0,
          commissionCents: commission,
          uncalculated: s?.uncalculated ?? 0,
          advancesCents: adv,
          netCents: commission - adv,
        };
      })
      .filter((r) => r.bookingsCount > 0 || r.uncalculated > 0 || r.advancesCents > 0);
  });
}

/** Calcula, com as porcentagens de agora, os atendidos do período que ainda não têm comissão (nem fechamento). */
export async function calculatePeriod(
  db: Db,
  actor: FinanceActor,
  period: { from: string; to: string },
): Promise<number> {
  assertOwner(actor);
  assertPeriod(period.from, period.to);
  return withTenant(db, actor.tenantId, async (tx) => {
    const tz = await timezoneOf(tx, actor.tenantId);
    const rows = await tx
      .select()
      .from(bookings)
      .where(and(openCompleted(actor.tenantId, tz, period.from, period.to), isNull(bookings.commissionCents)))
      .for("update");
    for (const row of rows) {
      const cents = await commissionForBooking(tx, actor.tenantId, row, row.chargedCents);
      await tx.update(bookings).set({ commissionCents: cents }).where(and(eq(bookings.tenantId, actor.tenantId), eq(bookings.id, row.id), isNull(bookings.commissionClosingId)));
    }
    return rows.length;
  });
}

export type CloseInput = { professionalId: string; from: string; to: string; paidMethod: PaymentMethod | null; note: string | null };

/** Fecha e marca como pago: cada reserva entra em um único fechamento (a coluna só aceita preencher uma vez). */
export async function closeCommission(db: Db, actor: FinanceActor, input: CloseInput): Promise<{ id: string; netCents: number }> {
  assertOwner(actor);
  assertPeriod(input.from, input.to);
  if (input.paidMethod !== null && !PAYMENT_METHODS.includes(input.paidMethod)) throw new FinanceError("Forma de pagamento inválida.");
  const note = input.note?.trim().slice(0, 300) || null;
  return withTenant(db, actor.tenantId, async (tx) => {
    const tz = await timezoneOf(tx, actor.tenantId);
    const rows = await tx
      .select({ id: bookings.id, commissionCents: bookings.commissionCents, value: valueCents })
      .from(bookings)
      .where(openCompleted(actor.tenantId, tz, input.from, input.to, input.professionalId))
      .for("update");
    if (rows.some((r) => r.commissionCents === null)) {
      throw new FinanceError("Há atendidos sem comissão calculada neste período. Use \"Calcular atendimentos\" antes de fechar.");
    }
    const advances = await tx
      .select({ id: commissionAdvances.id, amount: commissionAdvances.amountCents })
      .from(commissionAdvances)
      .where(and(eq(commissionAdvances.tenantId, actor.tenantId), eq(commissionAdvances.professionalId, input.professionalId), isNull(commissionAdvances.closingId), lte(commissionAdvances.date, input.to)))
      .for("update");
    if (rows.length === 0 && advances.length === 0) throw new FinanceError("Não há nada a fechar neste período.");
    const commission = rows.reduce((sum, r) => sum + (r.commissionCents ?? 0), 0);
    const gross = rows.reduce((sum, r) => sum + Number(r.value), 0);
    const advancesCents = advances.reduce((sum, a) => sum + a.amount, 0);
    const net = commission - advancesCents;
    if (net < 0) throw new FinanceError("Os vales em aberto são maiores que a comissão do período. Ajuste os vales ou o período.");
    const [closing] = await tx
      .insert(commissionClosings)
      .values({
        tenantId: actor.tenantId,
        professionalId: input.professionalId,
        periodStart: input.from,
        periodEnd: input.to,
        bookingsCount: rows.length,
        grossCents: gross,
        commissionCents: commission,
        advancesCents,
        netCents: net,
        paidMethod: input.paidMethod,
        note,
        createdByUserId: actor.userId,
      })
      .returning({ id: commissionClosings.id });
    if (rows.length > 0) {
      const updated = await tx
        .update(bookings)
        .set({ commissionClosingId: closing.id })
        .where(and(eq(bookings.tenantId, actor.tenantId), inArray(bookings.id, rows.map((r) => r.id)), isNull(bookings.commissionClosingId)))
        .returning({ id: bookings.id });
      if (updated.length !== rows.length) throw new FinanceError("Este período mudou enquanto fechava. Tente de novo.");
    }
    if (advances.length > 0) {
      await tx
        .update(commissionAdvances)
        .set({ closingId: closing.id })
        .where(and(eq(commissionAdvances.tenantId, actor.tenantId), inArray(commissionAdvances.id, advances.map((a) => a.id)), isNull(commissionAdvances.closingId)));
    }
    return { id: closing.id, netCents: net };
  });
}

export type ClosingItem = {
  id: string;
  professionalName: string;
  periodStart: string;
  periodEnd: string;
  bookingsCount: number;
  grossCents: number;
  commissionCents: number;
  advancesCents: number;
  netCents: number;
  paidAt: Date;
  paidMethod: string | null;
  note: string | null;
};

export async function listClosings(db: Db, actor: FinanceActor, limit = 50): Promise<ClosingItem[]> {
  assertOwner(actor);
  return withTenant(db, actor.tenantId, (tx) =>
    tx
      .select({
        id: commissionClosings.id,
        professionalName: professionals.name,
        periodStart: commissionClosings.periodStart,
        periodEnd: commissionClosings.periodEnd,
        bookingsCount: commissionClosings.bookingsCount,
        grossCents: commissionClosings.grossCents,
        commissionCents: commissionClosings.commissionCents,
        advancesCents: commissionClosings.advancesCents,
        netCents: commissionClosings.netCents,
        paidAt: commissionClosings.paidAt,
        paidMethod: commissionClosings.paidMethod,
        note: commissionClosings.note,
      })
      .from(commissionClosings)
      .innerJoin(professionals, and(eq(professionals.tenantId, commissionClosings.tenantId), eq(professionals.id, commissionClosings.professionalId)))
      .where(eq(commissionClosings.tenantId, actor.tenantId))
      .orderBy(desc(commissionClosings.paidAt))
      .limit(limit),
  );
}

export type AdvanceItem = { id: string; professionalId: string; professionalName: string; amountCents: number; date: string; note: string | null };

export async function listOpenAdvances(db: Db, actor: FinanceActor): Promise<AdvanceItem[]> {
  assertOwner(actor);
  return withTenant(db, actor.tenantId, (tx) =>
    tx
      .select({
        id: commissionAdvances.id,
        professionalId: commissionAdvances.professionalId,
        professionalName: professionals.name,
        amountCents: commissionAdvances.amountCents,
        date: commissionAdvances.date,
        note: commissionAdvances.note,
      })
      .from(commissionAdvances)
      .innerJoin(professionals, and(eq(professionals.tenantId, commissionAdvances.tenantId), eq(professionals.id, commissionAdvances.professionalId)))
      .where(and(eq(commissionAdvances.tenantId, actor.tenantId), isNull(commissionAdvances.closingId)))
      .orderBy(desc(commissionAdvances.date)),
  );
}

export async function createAdvance(
  db: Db,
  actor: FinanceActor,
  input: { professionalId: string; amountCents: number; date: string; note: string | null },
): Promise<void> {
  assertOwner(actor);
  if (!DAY.test(input.date)) throw new FinanceError("Data inválida.");
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > 100_000_00) {
    throw new FinanceError("Informe um valor entre R$ 0,01 e R$ 100.000,00.");
  }
  await withTenant(db, actor.tenantId, async (tx) => {
    const [pro] = await tx
      .select({ id: professionals.id })
      .from(professionals)
      .where(and(eq(professionals.tenantId, actor.tenantId), eq(professionals.id, input.professionalId)))
      .limit(1);
    if (!pro) throw new FinanceError("Profissional não encontrado.");
    await tx.insert(commissionAdvances).values({
      tenantId: actor.tenantId,
      professionalId: input.professionalId,
      amountCents: input.amountCents,
      date: input.date,
      note: input.note?.trim().slice(0, 300) || null,
      createdByUserId: actor.userId,
    });
  });
}

/** Só apaga vale ainda em aberto; o que já foi descontado num fechamento fica no histórico. */
export async function deleteAdvance(db: Db, actor: FinanceActor, advanceId: string): Promise<void> {
  assertOwner(actor);
  await withTenant(db, actor.tenantId, async (tx) => {
    const removed = await tx
      .delete(commissionAdvances)
      .where(and(eq(commissionAdvances.tenantId, actor.tenantId), eq(commissionAdvances.id, advanceId), isNull(commissionAdvances.closingId)))
      .returning({ id: commissionAdvances.id });
    if (removed.length === 0) throw new FinanceError("Vale não encontrado ou já descontado.");
  });
}
