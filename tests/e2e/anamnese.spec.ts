import { expect, test } from "@playwright/test";
import { loginAs, loginAsMember, open, randomIp, seedBooking, seedTenant } from "./helpers";

test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, extraHTTPHeaders: { "x-forwarded-for": randomIp() } });

test("anamnese: desligada não aparece; configura, preenche, destaca alerta, desliga e liga de novo", async ({ page, request }) => {
  const { slug } = await seedTenant(request);
  await seedBooking(request, slug, { customerName: "Marina Costa", phone: "(11) 91111-2222" });
  await loginAs(page, request, slug);

  // Desligada: a ficha do cliente não mostra a seção.
  await open(page, "/painel/clientes");
  await page.getByRole("link", { name: /Marina Costa/ }).first().click();
  await expect(page.getByRole("heading", { name: "Ficha de anamnese" })).toHaveCount(0);

  // Configura: liga, troca a pergunta de alergia, adiciona um campo de escolha e salva.
  await open(page, "/painel/configuracoes/anamnese");
  await page.getByRole("button", { name: "Criar o primeiro modelo" }).click();
  await page.getByLabel("Nome do modelo").fill("Ficha padrão");
  await page.getByLabel("Pergunta 1", { exact: true }).fill("Tem alergia a algum produto?");
  await page.getByRole("button", { name: "Adicionar pergunta" }).click();
  await page.getByLabel("Pergunta 7", { exact: true }).fill("Tipo de pele");
  await page.getByLabel("Tipo de resposta").last().selectOption({ label: "Escolher uma opção" });
  await page.getByLabel(/Opções/).fill("Seca\nOleosa\nMista");
  await page.getByRole("button", { name: "Salvar modelo" }).click();
  await expect(page.getByText("Modelo salvo").first()).toBeVisible();
  await page.getByRole("switch", { name: "Usar ficha de anamnese" }).click();
  await expect(page.getByText("Ficha de anamnese ligada").first()).toBeVisible();

  // Preenche a ficha na página do cliente.
  await open(page, "/painel/clientes");
  await page.getByRole("link", { name: /Marina Costa/ }).first().click();
  await expect(page.getByRole("heading", { name: "Ficha de anamnese" })).toBeVisible();
  await expect(page.getByText("Ainda não preenchida.")).toBeVisible();
  await page.getByRole("button", { name: "Preencher ficha" }).click();
  const dialog = page.getByRole("dialog", { name: "Ficha de anamnese" });
  const alergia = dialog.getByRole("group", { name: /Tem alergia a algum produto/ });
  await alergia.getByRole("button", { name: "Sim" }).click();
  await alergia.getByPlaceholder("Qual?").fill("Látex");
  await dialog.getByLabel("Tipo de pele").selectOption("Oleosa");
  // Sem o consentimento o botão fica desabilitado.
  await expect(dialog.getByRole("button", { name: "Salvar ficha" })).toBeDisabled();
  await dialog.getByLabel(/Confirmo que o cliente/).check();
  await dialog.getByRole("button", { name: "Salvar ficha" }).click();
  await expect(page.getByText("Ficha salva.").first()).toBeVisible();

  // O alerta aparece no topo e as respostas na ficha.
  const section = page.getByRole("region", { name: "Ficha de anamnese" });
  await expect(section.getByRole("list", { name: "Atenção" })).toContainText("Látex");
  await expect(section).toContainText("Oleosa");

  // Edita sem pedir o consentimento outra vez.
  await page.getByRole("button", { name: "Editar ficha" }).click();
  await expect(page.getByLabel(/Confirmo que o cliente/)).toHaveCount(0);
  await page.getByRole("dialog", { name: "Ficha de anamnese" }).getByRole("button", { name: "Cancelar" }).click();

  // Desliga: a seção some, mas a ficha continua guardada para quando ligar de novo.
  await open(page, "/painel/configuracoes/anamnese");
  await page.getByRole("switch", { name: "Usar ficha de anamnese" }).click();
  await expect(page.getByText("Ficha de anamnese desligada").first()).toBeVisible();
  await open(page, "/painel/clientes");
  await page.getByRole("link", { name: /Marina Costa/ }).first().click();
  await expect(page.getByRole("heading", { name: "Ficha de anamnese" })).toHaveCount(0);
  await open(page, "/painel/configuracoes/anamnese");
  await page.getByRole("switch", { name: "Usar ficha de anamnese" }).click();
  await expect(page.getByText("Ficha de anamnese ligada").first()).toBeVisible();
  await open(page, "/painel/clientes");
  await page.getByRole("link", { name: /Marina Costa/ }).first().click();
  await expect(page.getByRole("region", { name: "Ficha de anamnese" })).toContainText("Látex");
});

test("anamnese: só o proprietário configura; recepção preenche mas não apaga", async ({ page, request }) => {
  const { slug } = await seedTenant(request);
  await seedBooking(request, slug, { customerName: "Marina Costa", phone: "(11) 91111-2222" });
  await loginAs(page, request, slug);
  await open(page, "/painel/configuracoes/anamnese");
  await page.getByRole("button", { name: "Criar o primeiro modelo" }).click();
  await page.getByLabel("Nome do modelo").fill("Ficha padrão");
  await page.getByRole("button", { name: "Salvar modelo" }).click();
  await expect(page.getByText("Modelo salvo").first()).toBeVisible();
  await page.getByRole("switch", { name: "Usar ficha de anamnese" }).click();
  await expect(page.getByText("Ficha de anamnese ligada").first()).toBeVisible();

  await page.context().clearCookies();
  await loginAsMember(page, request, slug, "reception");
  await open(page, "/painel/configuracoes/anamnese");
  await expect(page).not.toHaveURL(/configuracoes\/anamnese/);
  await open(page, "/painel/clientes");
  await page.getByRole("link", { name: /Marina Costa/ }).first().click();
  await page.getByRole("button", { name: "Preencher ficha" }).click();
  const dialog = page.getByRole("dialog", { name: "Ficha de anamnese" });
  await dialog.getByRole("group", { name: /alergia/ }).getByRole("button", { name: "Não" }).click();
  await dialog.getByLabel(/Confirmo que o cliente/).check();
  await dialog.getByRole("button", { name: "Salvar ficha" }).click();
  await expect(page.getByText("Ficha salva.").first()).toBeVisible();
  await page.getByRole("button", { name: "Editar ficha" }).click();
  await expect(page.getByRole("button", { name: "Apagar ficha" })).toHaveCount(0);
});
