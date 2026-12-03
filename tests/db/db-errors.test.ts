import { describe, expect, it } from "vitest";
import { isDeadlock, isExclusionViolation, isSlotConflict } from "@/server/db-errors";

const wrapped = (code: string) => Object.assign(new Error("Failed query"), { cause: { code } });

describe("erros do banco na disputa por horário", () => {
  it("reconhece exclusão (23P01) e deadlock (40P01), mesmo embrulhados pelo Drizzle", () => {
    expect(isExclusionViolation(wrapped("23P01"))).toBe(true);
    expect(isDeadlock(wrapped("40P01"))).toBe(true);
    expect(isSlotConflict(wrapped("23P01"))).toBe(true);
    expect(isSlotConflict(wrapped("40P01"))).toBe(true);
  });

  it("não confunde com outros erros", () => {
    for (const code of ["23505", "23503", "42501", "57014"]) expect(isSlotConflict(wrapped(code))).toBe(false);
    expect(isSlotConflict(new Error("x"))).toBe(false);
    expect(isSlotConflict(null)).toBe(false);
  });
});
