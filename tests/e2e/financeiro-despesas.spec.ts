import { expect, test } from "@playwright/test";
import { loginAs, loginAsMember, open, randomIp, saoPauloDate, seedBooking, seedTenant } from "./helpers";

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

async function setFlags(page: import("@playwright/test").Page, wanted: { payments?: boolean; commissions?: boolean; expenses?: boolean }) {
  await open(page, "/painel/configuracoes/financeiro");
  const sw = (name: RegExp) => page.getByRole("switch", { name });
  for (const [name, on] of [[/Calcular comissão/, wanted.commissions], [/Registrar valor cobrado/, wanted.payments], [/Controlar despesas/, wanted.expenses]] as const) {
    if (on === undefined) continue;
    const el = sw(name);
    if ((await el.getAttribute("aria-checked")) !== String(on)) await el.click();
  }
  await page.getByRole("button", { name: "Salvar" }).first().click();
  await expect(page.getByText("Alterações salvas").first()).toBeVisible();
}

test("fluxo completo: atendimento + despesa no resumo, combinações de módulos e permissões", async ({ page, request }) => {
  const { slug } = await seedTenant(request);
  const booking = await seedBooking(request, slug, { customerName: "Marina Costa", phone: "(11) 91111-2222" });
  const day = saoPauloDate(booking.startsAt);
  const month = day.slice(0, 7);
  await loginAs(page, request, slug);
  const tabs = page.getByRole("navigation", { name: "Seções do financeiro" });

  // 1) Só despesas: abas Resumo e Despesas; Comissões volta para o Resumo; sem bloco de forma de pagamento.
  await setFlags(page, { expenses: true });
  await open(page, `/painel/financeiro?mes=${month}`);
  await expect(tabs.getByRole("link")).toHaveText(["Resumo", "Despesas"]);
  await open(page, `/painel/financeiro/comissoes?mes=${month}`);
  await expect(page).toHaveURL(new RegExp(`/painel/financeiro\\?mes=${month}`));
  await expect(page.getByRole("heading", { name: "Receita por forma de pagamento" })).toHaveCount(0);

  // 2) Liga pagamentos e comissões (40%), atende com R$ 100 no Pix e lança uma despesa de R$ 30.
  await setFlags(page, { payments: true, commissions: true });
  await open(page, `/painel/financeiro/comissoes?mes=${month}`);
  const card = page.locator("form").filter({ has: page.getByLabel(/comissão \(%\)/) }).first();
  await card.getByLabel(/comissão \(%\)/).fill("40");
  await card.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Comissão salva").first()).toBeVisible();
  await open(page, `/painel?data=${day}`);
  await page.getByText("Marina Costa").first().click();
  await page.getByRole("button", { name: "Atendido" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Atendimento concluído" });
  await dialog.getByLabel("Valor cobrado (R$)").fill("100");
  await dialog.getByRole("button", { name: "Pix", exact: true }).click();
  await dialog.getByRole("button", { name: "Marcar como atendido" }).click();
  await expect(page.getByText("Marcado como atendido").first()).toBeVisible();
  await open(page, `/painel/financeiro/despesas?mes=${month}`);
  await page.getByLabel("Descrição").fill("Materiais");
  await page.getByLabel("Categoria").selectOption({ label: "Materiais e produtos" });
  await page.getByLabel("Valor (R$)").fill("30");
  await page.getByLabel("Data").fill(`${month}-02`);
  await page.getByRole("button", { name: "Registrar despesa" }).click();
  await expect(page.getByRole("button", { name: "Apagar Materiais, R$ 30,00" })).toBeVisible();

  // 3) Resumo confere: 100 − 40 − 30 = 30, com Pix na forma de pagamento; abas na ordem certa; mês mantido ao trocar de aba.
  await page.getByRole("link", { name: "Resumo" }).click();
  await expect(tabs.getByRole("link")).toHaveText(["Resumo", "Despesas", "Comissões"]);
  const row = (label: string) => page.locator("div.flex.items-baseline", { hasText: label }).first();
  await expect(row("Receita dos atendimentos")).toContainText("R$ 100,00");
  await expect(row("Comissões")).toContainText("R$ 40,00");
  await expect(row("Despesas")).toContainText("R$ 30,00");
  await expect(row("Resultado")).toContainText("R$ 30,00");
  await expect(row("Pix")).toContainText("R$ 100,00");
  await expect(page.getByText("Não informado")).toHaveCount(0);

  // 4) Mês seguinte: sem lançamentos; o botão do mês anterior volta com os valores.
  await page.getByRole("link", { name: "Próximo mês" }).click();
  await expect(page.getByText("Nada lançado neste mês ainda.")).toBeVisible();
  await page.getByRole("link", { name: "Mês anterior" }).click();
  await expect(row("Resultado")).toContainText("R$ 30,00");

  // 5) Desliga as comissões: o resultado continua fechando (a linha de comissões fica enquanto houver valor no mês).
  await setFlags(page, { commissions: false });
  await open(page, `/painel/financeiro?mes=${month}`);
  await expect(tabs.getByRole("link")).toHaveText(["Resumo", "Despesas"]);
  await expect(row("Comissões")).toContainText("R$ 40,00");
  await expect(row("Resultado")).toContainText("R$ 30,00");

  // 6) Desliga tudo: o item some do menu e as telas voltam para as configurações.
  await setFlags(page, { payments: false, expenses: false });
  await open(page, "/painel/visao-geral");
  await expect(page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Financeiro" })).toHaveCount(0);
  await open(page, `/painel/financeiro?mes=${month}`);
  await expect(page).toHaveURL(/\/painel\/configuracoes\/financeiro/);
});

test("recepção e profissional não acessam o financeiro", async ({ page, request }) => {
  const { slug } = await seedTenant(request);
  await loginAs(page, request, slug);
  await setFlags(page, { expenses: true, commissions: true });
  for (const role of ["reception", "staff"] as const) {
    await page.context().clearCookies();
    await loginAsMember(page, request, slug, role);
    for (const path of ["/painel/financeiro", "/painel/financeiro/despesas", "/painel/financeiro/comissoes"]) {
      await open(page, path);
      await expect(page).not.toHaveURL(new RegExp(`${path}(\\?|$)`));
      await expect(page.getByRole("heading", { name: /Despesas|Resumo do mês|Comissões/ })).toHaveCount(0);
    }
  }
});
