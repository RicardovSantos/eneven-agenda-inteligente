import { expect, test } from "@playwright/test";
import { loginAs, open, randomIp, saoPauloDate, seedBooking, seedTenant } from "./helpers";

test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, extraHTTPHeaders: { "x-forwarded-for": randomIp() } });

test("despesas: liga o módulo, registra, edita, apaga e confere o resumo do mês", async ({ page, request }) => {
  const { slug } = await seedTenant(request);
  const booking = await seedBooking(request, slug, { customerName: "Marina Costa", phone: "(11) 91111-2222" });
  const month = saoPauloDate(booking.startsAt).slice(0, 7);
  await loginAs(page, request, slug);

  // Desligado: nenhum item Financeiro no menu e a tela redireciona para as configurações.
  await open(page, "/painel/visao-geral");
  await expect(page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Financeiro" })).toHaveCount(0);
  await open(page, `/painel/financeiro/despesas?mes=${month}`);
  await expect(page).toHaveURL(/\/painel\/configuracoes\/financeiro/);

  await page.getByRole("switch", { name: "Controlar despesas e ver o resumo financeiro" }).click();
  await page.getByRole("button", { name: "Salvar" }).first().click();
  await expect(page.getByText("Alterações salvas").first()).toBeVisible();

  // Registra duas despesas.
  await open(page, `/painel/financeiro/despesas?mes=${month}`);
  await expect(page.getByText("Nenhuma despesa neste mês.")).toBeVisible();
  const add = async (description: string, value: string, category: string) => {
    await page.getByLabel("Descrição").fill(description);
    await page.getByLabel("Categoria").selectOption({ label: category });
    await page.getByLabel("Valor (R$)").fill(value);
    await page.getByLabel("Data").fill(`${month}-05`);
    await page.getByRole("button", { name: "Registrar despesa" }).click();
    await expect(page.getByText("Despesa registrada.").first()).toBeVisible();
  };
  await add("Aluguel da sala", "1500", "Aluguel");
  await add("Conta de luz", "200,50", "Contas (água, luz, internet)");
  await expect(page.getByRole("button", { name: "Apagar Aluguel da sala, R$ 1.500,00" })).toBeVisible();
  await expect(page.getByText("R$ 1.700,50").first()).toBeVisible();

  // Edita o valor do aluguel.
  await page.getByRole("button", { name: "Editar Aluguel da sala" }).click();
  await page.getByLabel("Valor (R$)").fill("1400");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText("Despesa atualizada.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Apagar Aluguel da sala, R$ 1.400,00" })).toBeVisible();

  // Apaga a conta de luz.
  await page.getByRole("button", { name: /Apagar Conta de luz/ }).click();
  await expect(page.getByText("Despesa apagada.").first()).toBeVisible();
  await expect(page.getByText("Conta de luz")).toHaveCount(0);

  // Resumo: sem atendimentos, o resultado é só a despesa (negativo).
  await page.getByRole("link", { name: "Resumo" }).click();
  await expect(page).toHaveURL(new RegExp(`/painel/financeiro\\?mes=${month}`));
  await expect(page.getByRole("heading", { name: "Resumo do mês" })).toBeVisible();
  await expect(page.getByText("Aluguel", { exact: true })).toBeVisible();
  await expect(page.getByText("Resultado", { exact: true })).toBeVisible();
});
