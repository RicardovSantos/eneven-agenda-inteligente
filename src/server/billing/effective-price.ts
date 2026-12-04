import { and, eq } from "drizzle-orm";
import { billingDiscounts } from "@/db/schema";
import type { Db } from "@/db/types";

/** Menor valor que se cobra de um plano (o provedor também recusa valores muito baixos). */
export const PRICE_FLOOR_CENTS = 500;

export type DiscountLike = {
  id: string;
  kind: "fixed_price" | "percent";
  /** Centavos (`fixed_price`) ou percentual inteiro de 1 a 90 (`percent`). */
  value: number;
  planId: string | null;
  endsAt: Date | null;
  status: "active" | "ended" | "revoked";
};

/**
 * Preço de um plano para uma cobrança que começa em `at`, com o desconto do estabelecimento (se houver).
 * Função pura: sem desconto válido devolve exatamente o preço do plano. O resultado nunca passa do preço
 * do plano nem fica abaixo do piso. `discountId` só vem preenchido quando o desconto realmente baixou o valor.
 */
export function applyDiscount(planPriceCents: number, discount: DiscountLike | null, planId: string, at: Date): { priceCents: number; discountId: string | null } {
  const none = { priceCents: planPriceCents, discountId: null };
  if (!discount || discount.status !== "active") return none;
  if (discount.endsAt && at.getTime() >= discount.endsAt.getTime()) return none;
  if (discount.kind === "fixed_price" && discount.planId !== planId) return none;
  // Percentual: centavo mais próximo, meio para cima, em aritmética inteira.
  const calculated = discount.kind === "fixed_price" ? discount.value : Math.floor((planPriceCents * (100 - discount.value) + 50) / 100);
  const priceCents = Math.min(planPriceCents, Math.max(PRICE_FLOOR_CENTS, calculated));
  return priceCents === planPriceCents ? none : { priceCents, discountId: discount.id };
}

type Reader = Pick<Db, "select">;

/** O desconto ativo do estabelecimento (no máximo um, garantido pelo banco). */
export async function activeDiscount(db: Reader, tenantId: string) {
  const [row] = await db.select().from(billingDiscounts).where(and(eq(billingDiscounts.tenantId, tenantId), eq(billingDiscounts.status, "active"))).limit(1);
  return row ? { ...row, kind: row.kind as DiscountLike["kind"], status: row.status as DiscountLike["status"] } : null;
}

/**
 * Valor a cobrar de um estabelecimento num plano, para uma cobrança que começa em `at`. Todo lugar que
 * cria uma cobrança passa por aqui; a validação do pagamento continua comparando com o valor gravado.
 */
export async function effectivePrice(db: Reader, tenantId: string, plan: { id: string; priceCents: number }, at: Date): Promise<{ priceCents: number; discountId: string | null }> {
  return applyDiscount(plan.priceCents, await activeDiscount(db, tenantId), plan.id, at);
}
