import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const icon = path.join(root, "public/app-icons/calendar-v1-monochrome.png");

describe("QA do ícone monocromático da notificação", () => {
  it("é PNG 512×512 com canal alfa", async () => {
    const meta = await sharp(icon).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(512);
    expect(meta.hasAlpha).toBe(true);
  });

  it("é só silhueta: pixels brancos opacos ou totalmente transparentes, com margem livre", async () => {
    const { data, info } = await sharp(icon).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let opaque = 0;
    let minX = info.width, maxX = 0, minY = info.height, maxY = 0;
    for (let y = 0; y < info.height; y += 1) {
      for (let x = 0; x < info.width; x += 1) {
        const i = (y * info.width + x) * 4;
        const alpha = data[i + 3];
        // Sem meio-termo: o Android usa só o alfa e qualquer cor vira cinza/branco.
        expect(alpha === 0 || alpha === 255).toBe(true);
        if (alpha === 255) {
          opaque += 1;
          expect([data[i], data[i + 1], data[i + 2]]).toEqual([255, 255, 255]);
          minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
    }
    const coverage = opaque / (info.width * info.height);
    expect(coverage).toBeGreaterThan(0.08); // não está vazio
    expect(coverage).toBeLessThan(0.6); // não é um quadrado cheio
    // Margem de segurança nos quatro lados (a barra de status corta o excesso).
    expect(minX).toBeGreaterThanOrEqual(24);
    expect(minY).toBeGreaterThanOrEqual(24);
    expect(maxX).toBeLessThanOrEqual(512 - 24);
    expect(maxY).toBeLessThanOrEqual(512 - 24);
  });

  it("o service worker usa o ícone como badge da notificação, sem tirar o ícone colorido", () => {
    const template = readFileSync(path.join(root, "scripts/pwa/sw.template.js"), "utf8");
    expect(template).toContain('badge: "/app-icons/calendar-v1-monochrome.png"');
    expect(template).toContain('icon: "/brand/icon-192.png"');
  });
});
