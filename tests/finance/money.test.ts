import { describe, expect, it } from "vitest";
import { parseMoneyToCents } from "@/components/finance/complete-dialog";

describe("parseMoneyToCents", () => {
  it("lê valores em reais no formato brasileiro", () => {
    expect(parseMoneyToCents("80")).toBe(8000);
    expect(parseMoneyToCents("80,5")).toBe(8050);
    expect(parseMoneyToCents("80,50")).toBe(8050);
    expect(parseMoneyToCents("80.50")).toBe(8050);
    expect(parseMoneyToCents("1.234,56")).toBe(123456);
    expect(parseMoneyToCents("R$ 35,00")).toBe(3500);
    expect(parseMoneyToCents("0")).toBe(0);
  });
  it("recusa texto, negativo, excesso e centavos demais", () => {
    for (const bad of ["", "abc", "-5", "10,999", "1.2.3", "2000000", "5,"]) expect(parseMoneyToCents(bad), bad).toBeNull();
  });
});
