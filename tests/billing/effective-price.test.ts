import { describe, expect, it } from "vitest";
import { applyDiscount, PRICE_FLOOR_CENTS, type DiscountLike } from "@/server/billing/effective-price";

const PRO = "plano-profissional";
const ESSENCIAL = "plano-essencial";
const AT = new Date("2026-12-04T12:00:00Z");

function discount(overrides: Partial<DiscountLike> = {}): DiscountLike {
  return { id: "d1", kind: "fixed_price", value: 5500, planId: PRO, endsAt: null, status: "active", ...overrides };
}

describe("applyDiscount", () => {
  it("sem desconto devolve o preço do plano", () => {
    expect(applyDiscount(6990, null, PRO, AT)).toEqual({ priceCents: 6990, discountId: null });
  });

  it("preço fixo vale no plano em que foi combinado", () => {
    expect(applyDiscount(6990, discount(), PRO, AT)).toEqual({ priceCents: 5500, discountId: "d1" });
  });

  it("preço fixo não vale em outro plano", () => {
    expect(applyDiscount(3990, discount(), ESSENCIAL, AT)).toEqual({ priceCents: 3990, discountId: null });
  });

  it("preço fixo nunca passa do preço do plano", () => {
    expect(applyDiscount(3990, discount({ planId: ESSENCIAL }), ESSENCIAL, AT)).toEqual({ priceCents: 3990, discountId: null });
  });

  it("percentual arredonda para o centavo mais próximo, meio para cima", () => {
    expect(applyDiscount(6990, discount({ kind: "percent", value: 20, planId: null }), PRO, AT).priceCents).toBe(5592);
    expect(applyDiscount(3990, discount({ kind: "percent", value: 33, planId: null }), ESSENCIAL, AT).priceCents).toBe(2673);
    // 10% de 1005 = 904,5 → 905
    expect(applyDiscount(1005, discount({ kind: "percent", value: 10, planId: null }), PRO, AT).priceCents).toBe(905);
  });

  it("percentual acompanha qualquer plano", () => {
    expect(applyDiscount(3990, discount({ kind: "percent", value: 50, planId: null }), ESSENCIAL, AT)).toEqual({ priceCents: 1995, discountId: "d1" });
  });

  it("nunca fica abaixo do piso", () => {
    expect(applyDiscount(6990, discount({ value: 100 }), PRO, AT).priceCents).toBe(PRICE_FLOOR_CENTS);
    // 90% de R$ 39,90 = R$ 3,99, abaixo do piso de R$ 5,00.
    expect(applyDiscount(3990, discount({ kind: "percent", value: 90, planId: null }), ESSENCIAL, AT).priceCents).toBe(PRICE_FLOOR_CENTS);
  });

  it("o piso também não passa do preço do plano", () => {
    expect(applyDiscount(300, discount({ value: 100 }), PRO, AT).priceCents).toBe(300);
  });

  it("na data de fim já volta ao preço cheio; um milissegundo antes ainda tem desconto", () => {
    const endsAt = new Date("2027-12-04T12:00:00Z");
    expect(applyDiscount(6990, discount({ endsAt }), PRO, endsAt)).toEqual({ priceCents: 6990, discountId: null });
    expect(applyDiscount(6990, discount({ endsAt }), PRO, new Date(endsAt.getTime() - 1))).toEqual({ priceCents: 5500, discountId: "d1" });
  });

  it("aguardando o 1º pagamento (sem data de fim) tem desconto", () => {
    expect(applyDiscount(6990, discount({ endsAt: null }), PRO, AT).priceCents).toBe(5500);
  });

  it("desconto encerrado ou revogado não vale", () => {
    expect(applyDiscount(6990, discount({ status: "ended" }), PRO, AT)).toEqual({ priceCents: 6990, discountId: null });
    expect(applyDiscount(6990, discount({ status: "revoked" }), PRO, AT)).toEqual({ priceCents: 6990, discountId: null });
  });

  it("quando o desconto não muda o valor, não conta como aplicado", () => {
    expect(applyDiscount(5500, discount({ value: 5500 }), PRO, AT)).toEqual({ priceCents: 5500, discountId: null });
  });
});
