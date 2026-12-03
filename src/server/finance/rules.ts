import { and, asc, eq, isNull } from "drizzle-orm";
import { professionalServices, professionals, services } from "@/db/schema";
import type { Db } from "@/db/types";
import { withTenant } from "@/server/tenant-db";
import { FinanceError, type FinanceActor } from "./closings";

export type RuleRow = {
  professionalId: string;
  name: string;
  active: boolean;
  percent: number | null;
  exceptions: Array<{ serviceId: string; serviceName: string; percent: number | null }>;
};

function assertOwner(actor: FinanceActor) {
  if (actor.role !== "owner") throw new FinanceError("Só o proprietário define as comissões.");
}

/** Porcentagem válida (inteiro de 0 a 100) ou `null` para "sem comissão / usar a do profissional". */
export function parsePercent(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", ".").replace("%", "").trim());
  if (!Number.isInteger(n) || n < 0 || n > 100) throw new FinanceError("A comissão deve ser um número inteiro de 0 a 100.");
  return n;
}

export async function listCommissionRules(db: Db, actor: FinanceActor): Promise<RuleRow[]> {
  assertOwner(actor);
  return withTenant(db, actor.tenantId, async (tx) => {
    const pros = await tx
      .select({ id: professionals.id, name: professionals.name, active: professionals.active, percent: professionals.commissionPercent })
      .from(professionals)
      .where(and(eq(professionals.tenantId, actor.tenantId), isNull(professionals.archivedAt)))
      .orderBy(professionals.sortOrder, professionals.createdAt, professionals.id);
    const links = await tx
      .select({
        professionalId: professionalServices.professionalId,
        serviceId: professionalServices.serviceId,
        serviceName: services.name,
        percent: professionalServices.commissionPercent,
      })
      .from(professionalServices)
      .innerJoin(services, and(eq(services.tenantId, professionalServices.tenantId), eq(services.id, professionalServices.serviceId)))
      .where(and(eq(professionalServices.tenantId, actor.tenantId), isNull(services.archivedAt)))
      .orderBy(asc(services.name));
    return pros.map((p) => ({
      professionalId: p.id,
      name: p.name,
      active: p.active,
      percent: p.percent,
      exceptions: links
        .filter((l) => l.professionalId === p.id)
        .map((l) => ({ serviceId: l.serviceId, serviceName: l.serviceName, percent: l.percent })),
    }));
  });
}

/** Grava a porcentagem do profissional e as exceções por serviço. Vale só para atendimentos futuros. */
export async function saveCommissionRule(
  db: Db,
  actor: FinanceActor,
  input: { professionalId: string; percent: unknown; exceptions: Record<string, unknown> },
): Promise<void> {
  assertOwner(actor);
  const percent = parsePercent(input.percent);
  const exceptions = Object.entries(input.exceptions).map(([serviceId, value]) => [serviceId, parsePercent(value)] as const);
  await withTenant(db, actor.tenantId, async (tx) => {
    const updated = await tx
      .update(professionals)
      .set({ commissionPercent: percent })
      .where(and(eq(professionals.tenantId, actor.tenantId), eq(professionals.id, input.professionalId)))
      .returning({ id: professionals.id });
    if (updated.length === 0) throw new FinanceError("Profissional não encontrado.");
    for (const [serviceId, value] of exceptions) {
      await tx
        .update(professionalServices)
        .set({ commissionPercent: value })
        .where(
          and(
            eq(professionalServices.tenantId, actor.tenantId),
            eq(professionalServices.professionalId, input.professionalId),
            eq(professionalServices.serviceId, serviceId),
          ),
        );
    }
  });
}
