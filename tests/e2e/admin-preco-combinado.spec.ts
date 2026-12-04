import { expect, test } from "@playwright/test";
import { loginAsSuperAdmin, open, randomIp, seedTenant } from "./helpers";

test.use({
  viewport: { width: 1280, height: 800 },
  hasTouch: false,
  extraHTTPHeaders: { "x-forwarded-for": randomIp() },
});

test("Admin combina um preço, vê o valor, substitui e encerra", async ({ page, request }) => {
  const tenant = await seedTenant(request, { status: "active" });
  await loginAsSuperAdmin(page, request);
  await open(page, `/admin/estabelecimentos/${tenant.tenantId}`);

  const card = page.getByRole("region", { name: "Preço combinado" });
  await expect(card.getByText(/Sem preço combinado/)).toBeVisible();

  await card.getByRole("button", { name: "Combinar preço" }).click();
  const save = card.getByRole("button", { name: "Salvar preço combinado" });
  await expect(save).toBeDisabled();

  // Preço acima do plano: a prévia avisa e o servidor recusa.
  await card.getByLabel(/Preço por mês/).fill("9999,00");
  await card.getByLabel("Motivo (obrigatório)").fill("Teste E2E");
  await expect(card.getByText(/não baixa o preço do plano/)).toBeVisible();
  await save.click();
  await expect(card.getByRole("alert")).toContainText(/menor que o preço do plano/);

  // Abaixo do piso.
  await card.getByLabel(/Preço por mês/).fill("2,00");
  await save.click();
  await expect(card.getByRole("alert")).toContainText(/R\$\s?5,00/);

  // Válido.
  await card.getByLabel(/Preço por mês/).fill("20,00");
  await expect(card.getByText(/Vai cobrar R\$\s?20,00\/mês por 12 cobranças/)).toBeVisible();
  await save.click();
  await expect(card.getByText("Preço fixo de R$ 20,00/mês")).toBeVisible();
  await expect(card.getByText("Teste E2E")).toBeVisible();
  await expect(card.getByText(/Começa na próxima cobrança paga/)).toBeVisible();
  await page.screenshot({ path: "test-results/preco-combinado-desktop-ativo.png", fullPage: true });

  // Substituir exige confirmação.
  await card.getByRole("button", { name: "Substituir", exact: true }).click();
  await card.getByLabel("Tipo").selectOption("percent");
  await card.getByLabel(/Desconto \(%\)/).fill("10");
  await card.getByLabel("Motivo (obrigatório)").fill("Novo acordo");
  await card.getByRole("button", { name: "Substituir preço" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Substituir" }).click();
  await expect(card.getByText("10% de desconto")).toBeVisible();

  // Encerrar.
  await card.getByRole("button", { name: "Encerrar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Encerrar" }).click();
  await expect(card.getByText(/Sem preço combinado/)).toBeVisible();
  await expect(card.getByText(/Histórico \(2\)/)).toBeVisible();
});

test("Preço combinado no celular, sem rolagem lateral", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const tenant = await seedTenant(request, { status: "active" });
  await loginAsSuperAdmin(page, request);
  await open(page, `/admin/estabelecimentos/${tenant.tenantId}`);
  const card = page.getByRole("region", { name: "Preço combinado" });
  await card.getByRole("button", { name: "Combinar preço" }).click();
  await expect(card.getByLabel(/Preço por mês/)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await page.screenshot({ path: "test-results/preco-combinado-mobile-form.png", fullPage: true });
});
