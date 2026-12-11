import { expect, test, type Page } from "@playwright/test";
import { loginAs, open, seedTenant } from "./helpers";

/**
 * Modo "app Android" (TWA): o app abre `/painel?origem=app`; o site marca o <html> com data-app="twa" e
 * esconde cobrança e assinatura (política de pagamentos da Google Play). No navegador comum nada muda.
 */

const ASSINATURA = "/painel/configuracoes/assinatura";
const AVISO_NO_APP = /não é possível ver nem alterar o plano/;

/** Textos visíveis (não escondidos por CSS) da página que casam com o padrão. */
async function visibleTexts(page: Page, pattern: RegExp): Promise<string[]> {
  const found: string[] = [];
  for (const element of await page.getByText(pattern).all()) {
    if (await element.isVisible()) found.push((await element.innerText()).trim().slice(0, 80));
  }
  return found;
}

test.describe("app Android: cobrança escondida", () => {
  test("dentro do app: sem preço, Pix, boleto nem botão de assinar, só o aviso neutro", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    await loginAs(page, request, slug);
    await open(page, "/painel?origem=app");
    await expect(page.locator("html")).toHaveAttribute("data-app", "twa");

    await open(page, ASSINATURA); // sem ?origem=app: o sessionStorage da aba mantém o modo app
    await expect(page.locator("html")).toHaveAttribute("data-app", "twa");
    await expect(page.getByRole("heading", { name: "Plano e faturas" })).toBeVisible();
    await expect(page.getByText(AVISO_NO_APP)).toBeVisible();
    // O aviso não manda pagar em outro lugar (regra de pagamentos da Play).
    await expect(page.getByText(/pelo site|fora do aplicativo/i)).toHaveCount(0);

    expect(await visibleTexts(page, /R\$/)).toEqual([]);
    expect(await visibleTexts(page, /\/mês/)).toEqual([]);
    expect(await visibleTexts(page, /\bPix\b|\bboleto\b|cartão/i)).toEqual([]);
    await expect(page.getByRole("button", { name: /assinar|assinatura/i }).filter({ visible: true })).toHaveCount(0);
  });

  test("menu de configurações: 'Plano e faturas' some no app e continua no navegador comum", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    await loginAs(page, request, slug);
    const linha = page.getByRole("link", { name: /Plano e faturas/ });
    await open(page, "/painel/configuracoes");
    await expect(linha).toBeVisible();
    await open(page, "/painel?origem=app");
    await open(page, "/painel/configuracoes");
    await expect(page.locator("html")).toHaveAttribute("data-app", "twa");
    await expect(linha).toBeHidden();
  });

  test("navegador comum: a cobrança continua igual e o aviso do app não aparece", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    await loginAs(page, request, slug);
    await open(page, ASSINATURA);
    await expect(page.locator("html")).not.toHaveAttribute("data-app", "twa");
    await expect(page.getByRole("heading", { name: "Seu plano" }).or(page.getByRole("heading", { level: 2 }).first())).toBeVisible();
    await expect(page.getByText(AVISO_NO_APP)).toBeHidden();
    expect((await visibleTexts(page, /R\$/)).length).toBeGreaterThan(0);
  });

  test("o modo app vale para as páginas seguintes da mesma aba, mas não vaza para outra aba", async ({ page, request, context }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    await loginAs(page, request, slug);
    await open(page, "/painel?origem=app");
    await open(page, "/painel/clientes");
    await expect(page.locator("html")).toHaveAttribute("data-app", "twa");

    // Outra aba do mesmo navegador (o Chrome comum do aparelho) não herda o modo app.
    const other = await context.newPage();
    await open(other, "/painel/clientes");
    await expect(other.locator("html")).not.toHaveAttribute("data-app", "twa");
  });

  test("conta em atraso: o link 'Ver plano e faturas' some no app e aparece no navegador", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "past_due" });
    await loginAs(page, request, slug);

    await open(page, "/painel");
    await expect(page.getByRole("link", { name: "Ver plano e faturas" }).filter({ visible: true })).toHaveCount(1);

    await open(page, "/painel?origem=app");
    // A faixa muda conforme a carência (aviso de pagamento pendente ou somente leitura); o link some nas duas.
    await expect(page.getByText(/Pagamento pendente|modo somente leitura/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver plano e faturas" }).filter({ visible: true })).toHaveCount(0);
  });
});

test.describe("app Android: faixa de instalar o PWA", () => {
  const fire = (page: Page) =>
    page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
      event.prompt = async () => {};
      event.userChoice = Promise.resolve({ outcome: "dismissed" });
      window.dispatchEvent(event);
    });

  test("no navegador oferece instalar; dentro do app nunca", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    await loginAs(page, request, slug);

    await open(page, "/painel");
    await fire(page);
    await expect(page.getByRole("region", { name: "Instalar o aplicativo" })).toBeVisible();

    await page.evaluate(() => localStorage.clear());
    await open(page, "/painel?origem=app");
    await fire(page);
    await expect(page.getByRole("region", { name: "Instalar o aplicativo" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Instalar app" })).toHaveCount(0);
  });
});

test.describe("app Android: link de cobrança dos e-mails", () => {
  test("/ir_assinatura redireciona 307 para a assinatura, sem repassar parâmetros", async ({ request }) => {
    const response = await request.get("/ir_assinatura?next=https://evil.example&origem=app", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers()["location"]).toBe(ASSINATURA);
  });

  test("logado, o link cai na tela de assinatura", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    await loginAs(page, request, slug);
    await page.goto("/ir_assinatura");
    await expect(page).toHaveURL(new RegExp(`${ASSINATURA}$`));
    await expect(page.getByRole("heading", { name: "Plano e faturas" })).toBeVisible();
  });

  test("a página pública de um salão continua abrindo (a rota nova não engole links de salão)", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    const response = await page.goto(`/${slug}`);
    expect(response?.status()).toBe(200);
  });
});

test.describe("atalhos do ícone do app", () => {
  test("/painel?novo=1 abre o diálogo de novo agendamento; sem o parâmetro a agenda abre normal", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    await loginAs(page, request, slug);

    await open(page, "/painel?novo=1&origem=app");
    await expect(page.getByRole("dialog", { name: "Novo agendamento" })).toBeVisible();

    await open(page, "/painel");
    await expect(page.getByRole("dialog", { name: "Novo agendamento" })).toHaveCount(0);
  });

  test("em somente leitura o atalho não abre o diálogo", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "read_only" });
    await loginAs(page, request, slug);
    await open(page, "/painel?novo=1");
    await expect(page.getByRole("dialog", { name: "Novo agendamento" })).toHaveCount(0);
  });

  test("/painel?view=dia (atalho Agenda de hoje) abre a lista do dia", async ({ page, request }) => {
    const { slug } = await seedTenant(request, { status: "active" });
    await loginAs(page, request, slug);
    const response = await open(page, "/painel?view=dia&origem=app");
    expect(response?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("data-app", "twa");
  });
});
