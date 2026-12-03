import { describe, expect, it } from "vitest";
import { computeCommissionCents, percentFor } from "@/server/finance/commission";

const none = new Map<string, number | null>();

describe("computeCommissionCents", () => {
  it("aplica a porcentagem do profissional sobre o total", () => {
    expect(computeCommissionCents({ lines: [{ serviceId: "a", priceCents: 10000 }], totalCents: 10000, chargedCents: null, professionalPercent: 40, serviceOverrides: none })).toBe(4000);
  });

  it("a exceção do serviço vence a do profissional", () => {
    const overrides = new Map([["b", 60]]);
    const lines = [{ serviceId: "a", priceCents: 5000 }, { serviceId: "b", priceCents: 5000 }];
    expect(computeCommissionCents({ lines, totalCents: 10000, chargedCents: null, professionalPercent: 40, serviceOverrides: overrides })).toBe(2000 + 3000);
  });

  it("exceção 0% zera só aquele serviço", () => {
    const overrides = new Map([["a", 0]]);
    const lines = [{ serviceId: "a", priceCents: 5000 }, { serviceId: "b", priceCents: 5000 }];
    expect(computeCommissionCents({ lines, totalCents: 10000, chargedCents: null, professionalPercent: 50, serviceOverrides: overrides })).toBe(2500);
  });

  it("rateia o desconto em proporção ao preço de cada serviço", () => {
    const lines = [{ serviceId: "a", priceCents: 6000 }, { serviceId: "b", priceCents: 4000 }];
    const overrides = new Map([["b", 10]]);
    // cobrado 8000 de 10000 (20% de desconto): base a=4800 a 50% = 2400; base b=3200 a 10% = 320
    expect(computeCommissionCents({ lines, totalCents: 10000, chargedCents: 8000, professionalPercent: 50, serviceOverrides: overrides })).toBe(2720);
  });

  it("valor cobrado maior que o total (gorjeta, acréscimo) também entra na base", () => {
    expect(computeCommissionCents({ lines: [{ serviceId: "a", priceCents: 10000 }], totalCents: 10000, chargedCents: 12000, professionalPercent: 50, serviceOverrides: none })).toBe(6000);
  });

  it("arredonda uma vez no fim, meio centavo para cima", () => {
    // 3 linhas de 33,33... cada com 50%: somar arredondando linha a linha daria 50; o certo é 1/2 de 100 = 50
    const lines = [{ serviceId: null, priceCents: 3333 }, { serviceId: null, priceCents: 3333 }, { serviceId: null, priceCents: 3334 }];
    expect(computeCommissionCents({ lines, totalCents: 10000, chargedCents: null, professionalPercent: 50, serviceOverrides: none })).toBe(5000);
    // 1 centavo a 50% = 0,5 -> 1
    expect(computeCommissionCents({ lines: [{ serviceId: null, priceCents: 1 }], totalCents: 1, chargedCents: null, professionalPercent: 50, serviceOverrides: none })).toBe(1);
    // 1 centavo a 49% = 0,49 -> 0
    expect(computeCommissionCents({ lines: [{ serviceId: null, priceCents: 1 }], totalCents: 1, chargedCents: null, professionalPercent: 49, serviceOverrides: none })).toBe(0);
  });

  it("sem porcentagem, sem total ou cobrado zero, a comissão é zero", () => {
    const line = [{ serviceId: "a", priceCents: 10000 }];
    expect(computeCommissionCents({ lines: line, totalCents: 10000, chargedCents: null, professionalPercent: null, serviceOverrides: none })).toBe(0);
    expect(computeCommissionCents({ lines: [], totalCents: 0, chargedCents: null, professionalPercent: 50, serviceOverrides: none })).toBe(0);
    expect(computeCommissionCents({ lines: line, totalCents: 10000, chargedCents: 0, professionalPercent: 50, serviceOverrides: none })).toBe(0);
  });

  it("serviço apagado (sem id) usa a porcentagem do profissional", () => {
    expect(percentFor(null, 30, new Map([["x", 70]]))).toBe(30);
    expect(percentFor("x", null, new Map([["x", null]]))).toBe(0);
  });
});
