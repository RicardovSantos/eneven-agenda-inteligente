import { expect, test } from "@playwright/test";
import { loginAs, open, randomIp, saoPauloDate, seedBooking, seedTenant } from "./helpers";

// Tela larga (a agenda de computador tem o detalhe ao lado) e IP próprio deste arquivo.
test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, extraHTTPHeaders: { "x-forwarded-for": randomIp() } });

test("comissão: liga o módulo, define a porcentagem, atende com valor cobrado e fecha o pagamento", async ({ page, request }) => {
  const { slug } = await seedTenant(request);
  const booking = await seedBooking(request, slug, { customerName: "Marina Costa", phone: "(11) 91111-2222" });
  const day = saoPauloDate(booking.startsAt);
  await loginAs(page, request, slug);

  // Desligado: sem item Financeiro no menu e "Atendido" com um toque (o servidor também ignora o valor).
  await open(page, "/painel/visao-geral");
  await expect(page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Financeiro" })).toHaveCount(0);

  // Liga as comissões em Configurações.
  await open(page, "/painel/configuracoes/financeiro");
  await page.getByRole("switch", { name: "Calcular comissão da equipe" }).click();
  await page.getByRole("button", { name: "Salvar" }).first().click();
  await expect(page.getByText("Alterações salvas").first()).toBeVisible();

  // Aparece o item Financeiro; define 40% para o profissional.
  await open(page, `/painel/financeiro/comissoes?mes=${day.slice(0, 7)}`);
  await expect(page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Financeiro" })).toBeVisible();
  const card = page.locator("form").filter({ has: page.getByLabel(/comissão \(%\)/) }).first();
  await card.getByLabel(/comissão \(%\)/).fill("40");
  await card.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Comissão salva").first()).toBeVisible();

  // Atende o agendamento informando o valor cobrado e a forma de pagamento.
  await open(page, `/painel?data=${day}`);
  await page.getByText("Marina Costa").first().click();
  await page.getByRole("button", { name: "Atendido" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Atendimento concluído" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Valor cobrado (R$)").fill("100");
  await dialog.getByRole("button", { name: "Pix", exact: true }).click();
  await dialog.getByRole("button", { name: "Marcar como atendido" }).click();
  await expect(page.getByText("Marcado como atendido").first()).toBeVisible();

  // 40% de R$ 100,00 = R$ 40,00 a pagar; fecha e marca como pago.
  await open(page, `/painel/financeiro/comissoes?mes=${day.slice(0, 7)}`);
  await expect(page.getByText("A pagar: R$ 40,00")).toBeVisible();
  await page.getByRole("button", { name: "Fechar e marcar como pago" }).click();
  const close = page.getByRole("dialog", { name: /Fechar comissão/ });
  await close.getByRole("button", { name: "Confirmar pagamento" }).click();
  await expect(page.getByText("Fechamento registrado como pago.").first()).toBeVisible();
  await expect(page.getByText("Nada a pagar neste período.")).toBeVisible();
  await expect(page.getByText(/R\$ 40,00 pagos/)).toBeVisible();
});
