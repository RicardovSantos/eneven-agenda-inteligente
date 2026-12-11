import path from "node:path";
import { test, type APIRequestContext } from "@playwright/test";
import { loginAs, open, randomIp, saoPauloDate, seedBooking, seedTenant } from "./helpers";

/**
 * Capturas para a ficha da Google Play (1080×1920, proporção 9:16): celular 360×640 com fator 3, tema claro,
 * em modo app (?origem=app, sem cobrança), só com dados fictícios. Só roda com `SHOTS_DIR`:
 *   SHOTS_DIR=capturas/loja-play pnpm exec playwright test -c playwright.capturas.config.ts tests/e2e/loja-play-shots.spec.ts
 */
const DIR = process.env.SHOTS_DIR;
test.skip(!DIR, "defina SHOTS_DIR para gerar as capturas");

const NAMES = ["Ana Souza", "Carla Lima", "Juliana Reis", "Marina Costa", "Paula Mendes", "Renata Alves", "Bruna Dias", "Fernanda Luz"];
const TIMES = ["09:00", "10:00", "11:30", "14:00", "15:30", "17:00"];
const addDays = (date: string, days: number) =>
  new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + days)).toISOString().slice(0, 10);
const isSunday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay() === 0;

async function seedWeek(request: APIRequestContext, slug: string, today: string) {
  let n = 0;
  for (let offset = -3; offset <= 6; offset += 1) {
    const date = addDays(today, offset);
    if (isSunday(date)) continue;
    for (let i = 0; i < 5; i += 1) {
      n += 1;
      await seedBooking(request, slug, {
        startsAt: `${date}T${TIMES[i]}:00-03:00`,
        serviceIndex: i % 3,
        professionalIndex: i % 2,
        customerName: NAMES[(n + i) % NAMES.length],
        phone: `(11) 9${String(1_000_000 + n).padStart(4, "0").slice(-4)}-${String(2000 + n).slice(-4)}`,
        status: offset < 0 ? "completed" : i % 2 === 0 ? "confirmed" : "scheduled",
      });
    }
  }
}

test("capturas da ficha da Play (modo app, 1080×1920)", async ({ browser, request }) => {
  test.setTimeout(300_000);
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
    extraHTTPHeaders: { "x-forwarded-for": randomIp() },
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`,
  });
  const page = await context.newPage();
  const shot = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(DIR!, `${name}.png`) });
  };

  const tenant = await seedTenant(request, { name: "Studio Aurora", extraProfessionals: ["Léo"], color: "#B4237A", status: "active" });
  await seedWeek(request, tenant.slug, saoPauloDate(new Date().toISOString()));
  await loginAs(page, request, tenant.slug);

  await open(page, "/painel?origem=app");
  await shot("01-agenda-hoje");
  await open(page, "/painel?view=semana");
  await shot("02-agenda-semana");
  await open(page, "/painel?novo=1");
  await shot("03-novo-agendamento");
  await open(page, "/painel/clientes");
  await shot("04-clientes");
  await open(page, "/painel/financeiro");
  await shot("05-financeiro");
  await open(page, "/painel/visao-geral");
  await shot("06-visao-geral");
  await open(page, "/painel/configuracoes");
  await shot("07-configuracoes");
  await open(page, `/${tenant.slug}`);
  await shot("08-pagina-publica");
  await context.close();
});
