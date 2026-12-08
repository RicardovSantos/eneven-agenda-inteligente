import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { chooseFirstSlot, fillCustomer, loginAs, open, randomIp, saoPauloDate, seedTenant, uniquePhone } from "./helpers";

/**
 * Capturas da anamnese por serviço (revisão visual). Só roda com `SHOTS_DIR`:
 *   SHOTS_DIR=.data/capturas pnpm exec playwright test -c playwright.capturas.config.ts tests/e2e/anamnese-por-servico-shots.spec.ts
 */
const DIR = process.env.SHOTS_DIR;
test.skip(!DIR, "defina SHOTS_DIR para gerar as capturas");
test.use({ extraHTTPHeaders: { "x-forwarded-for": randomIp() } });

const VARIANTS = [
  { name: "390-claro", width: 390, height: 844, colorScheme: "light" as const },
  { name: "390-escuro", width: 390, height: 844, colorScheme: "dark" as const },
  { name: "1280-claro", width: 1280, height: 800, colorScheme: "light" as const },
  { name: "1280-escuro", width: 1280, height: 800, colorScheme: "dark" as const },
];
const ANAMNESIS = {
  templates: [
    { name: "Facial", fields: [{ label: "Tem alergia?", type: "yesno", required: true, detail: true }, { label: "Tipo de pele", type: "choice", options: ["Seca", "Oleosa", "Mista"] }, { label: "Observações", type: "long" }] },
    { name: "Cuidados", fields: [{ label: "Tem alergia?", type: "yesno", required: true, detail: true }, { label: "Cicatriza bem?", type: "yesno" }] },
  ],
  links: [{ serviceIndex: 0, templateIndex: 0, required: true }, { serviceIndex: 1, templateIndex: 1, required: false }],
};

const shot = (page: Page, v: string, name: string, fullPage = true) =>
  page.screenshot({ path: path.join(DIR!, `${v}-${name}.png`), fullPage });

for (const v of VARIANTS) {
  test(`capturas ${v.name}`, async ({ browser, request }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({
      viewport: { width: v.width, height: v.height },
      colorScheme: v.colorScheme,
      locale: "pt-BR",
      timezoneId: "America/Sao_Paulo",
      extraHTTPHeaders: { "x-forwarded-for": randomIp() },
    });
    const page = await context.newPage();
    const { slug } = await seedTenant(request, { anamnesis: ANAMNESIS });
    const phone = uniquePhone();

    // Agendamento público: ficha obrigatória (erro) e opcional (Pular), com as duas perguntas juntas.
    await open(page, `/${slug}`);
    await page.getByLabel("Piercing hélix").check();
    await page.getByRole("button", { name: "Continuar" }).click();
    await chooseFirstSlot(page);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByRole("region", { name: "Ficha de saúde" })).toBeVisible();
    await fillCustomer(page, { name: "Marina Costa", phone });
    await page.getByRole("button", { name: "Confirmar agendamento" }).click();
    await expect(page.getByText("Marque a caixa para autorizar o registro dos seus dados de saúde.")).toBeVisible();
    await shot(page, v.name, "publico-obrigatoria-erro");

    await page.getByLabel(/Autorizo o registro/).check();
    await page.getByLabel(/Concordo com o uso dos meus dados/).check();
    await page.getByRole("button", { name: "Confirmar agendamento" }).click();
    await expect(page.getByText("Resposta obrigatória.")).toBeVisible();
    await shot(page, v.name, "publico-obrigatoria-resposta-obrigatoria");

    await open(page, `/${slug}`);
    await page.getByLabel("Piercing tragus").check();
    await page.getByRole("button", { name: "Continuar" }).click();
    const slot = await chooseFirstSlot(page);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByRole("region", { name: "Ficha de saúde" })).toBeVisible();
    await shot(page, v.name, "publico-opcional");

    // Cliente novo agenda preenchendo; depois o mesmo telefone fica pendente.
    const fill = async () => {
      await fillCustomer(page, { name: "Marina Costa", phone });
      await page.getByRole("region", { name: "Ficha de saúde" }).getByRole("group", { name: /Tem alergia/ }).getByRole("button", { name: "Sim" }).click();
      await page.getByPlaceholder("Qual?").fill("Látex");
      await page.getByLabel(/Autorizo o registro/).check();
      await page.getByLabel(/Concordo com o uso dos meus dados/).check();
      await page.getByRole("button", { name: "Confirmar agendamento" }).click();
      await expect(page.getByRole("heading", { name: "Agendamento confirmado" })).toBeVisible();
    };
    await fill();
    await open(page, `/${slug}`);
    await page.getByLabel("Piercing tragus").check();
    await page.getByRole("button", { name: "Continuar" }).click();
    const slot2 = await chooseFirstSlot(page);
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("button", { name: "Pular" }).click();
    await fillCustomer(page, { name: "Outra Pessoa", phone });
    await shot(page, v.name, "publico-pulada");
    await page.getByRole("button", { name: "Preencher agora" }).click();
    await page.getByRole("group", { name: /Tem alergia/ }).getByRole("button", { name: "Não" }).click();
    await page.getByLabel(/Autorizo o registro/).check();
    await page.getByLabel(/Concordo com o uso dos meus dados/).check();
    await page.getByRole("button", { name: "Confirmar agendamento" }).click();
    await expect(page.getByRole("heading", { name: "Agendamento confirmado" })).toBeVisible();

    // Painel.
    await loginAs(page, request, slug);
    await open(page, "/painel/configuracoes/anamnese");
    await shot(page, v.name, "config-modelos");
    await open(page, "/painel/servicos");
    await page.getByRole("button", { name: /Piercing hélix/ }).first().click();
    await expect(page.getByLabel("Ficha de anamnese")).toBeVisible();
    await shot(page, v.name, "servico-seletor", false);
    await open(page, `/painel?data=${saoPauloDate(slot2.startsAt)}`);
    await page.getByRole("button", { name: new RegExp(`^${slot2.time}, `) }).click();
    await expect(page.getByRole("region", { name: "Ficha de saúde do agendamento" })).toContainText("aguardando");
    await shot(page, v.name, "agenda-ficha-pendente", false);
    await open(page, `/painel?data=${saoPauloDate(slot.startsAt)}`);
    await open(page, "/painel/clientes");
    await page.getByRole("link", { name: /Marina Costa/ }).first().click();
    await expect(page.getByRole("region", { name: "Ficha de anamnese" })).toContainText("Látex");
    await shot(page, v.name, "cliente-ficha");
    await page.getByRole("button", { name: "Editar ficha" }).click();
    await expect(page.getByLabel("Preencher com o modelo")).toBeVisible();
    await shot(page, v.name, "cliente-editar-ficha", false);
    await context.close();
  });
}
