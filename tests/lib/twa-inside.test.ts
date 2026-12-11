import { describe, expect, it } from "vitest";
import { isInsideAndroidApp } from "@/lib/twa";

const root = (value: string | null) => ({ getAttribute: (name: string) => (name === "data-app" ? value : null) });

describe("isInsideAndroidApp (a faixa de instalar o PWA depende dela)", () => {
  it("true só quando o <html> está marcado data-app=twa", () => {
    expect(isInsideAndroidApp(root("twa"))).toBe(true);
    expect(isInsideAndroidApp(root(null))).toBe(false);
    expect(isInsideAndroidApp(root(""))).toBe(false);
    expect(isInsideAndroidApp(root("outro"))).toBe(false);
  });

  it("sem documento (servidor ou teste sem DOM) é false e não lança erro", () => {
    expect(isInsideAndroidApp(undefined)).toBe(false);
  });
});
