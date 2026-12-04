import { and, eq } from "drizzle-orm";
import { billingDiscounts } from "@/db/schema";
import type { Db } from "@/db/types";

import { applyDiscount, type DiscountLike } from "./discount-math";

export { applyDiscount, PRICE_FLOOR_CENTS, type DiscountLike } from "./discount-math";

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
