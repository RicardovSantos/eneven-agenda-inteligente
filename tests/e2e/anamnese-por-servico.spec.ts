import { expect, test, type Page } from "@playwright/test";
import {
  chooseFirstSlot,
  fillCustomer,
  listBookings,
  loginAs,
  open,
  randomIp,
  saoPauloDate,
  seedTenant,
  uniquePhone,
} from "./helpers";

// IP próprio deste arquivo: a reserva pública tem limite por IP no servidor de desenvolvimento.
test.use({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": randomIp() } });

/**
 * Serviço 0 (Piercing hélix): ficha "Facial" OBRIGATÓRIA. Serviço 1 (Piercing tragus): ficha "Cuidados" opcional,
 * com a mesma pergunta de alergia do Facial. Serviço 2 (Troca de joia): sem ficha.
 */
const ANAMNESIS = {
  templates: [
    { name: "Facial", fields: [{ label: "Tem alergia?", type: "yesno", required: true, detail: true }, { label: "Observações", type: "long" }] },
    { name: "Cuidados", fields: [{ label: "Tem alergia?", type: "yesno", required: true, detail: true }, { label: "Cicatriza bem?", type: "yesno" }] },
  ],
  links: [
    { serviceIndex: 0, templateIndex: 0, required: true },
    { serviceIndex: 1, templateIndex: 1, required: false },
  ],
};
const seed = (request: Parameters<typeof seedTenant>[0]) => seedTenant(request, { anamnesis: ANAMNESIS });

/** Escolhe os serviços (um ou mais), o primeiro horário e chega ao passo "Seus dados". */
async function goToData(page: Page, slug: string, serviceNames: string[]) {
  await open(page, `/${slug}`);
  for (const name of serviceNames) await page.getByLabel(name).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  const slot = await chooseFirstSlot(page);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Seus dados" })).toBeVisible();
  return slot;
}

const consent = (page: Page) => page.getByLabel(/Concordo com o uso dos meus dados/).check();
const confirm = (page: Page) => page.getByRole("button", { name: "Confirmar agendamento" }).click();
const ficha = (page: Page) => page.getByRole("region", { name: "Ficha de saúde" });

test("sem serviço com ficha o agendamento não mostra a ficha de saúde", async ({ page, request }) => {
  const { slug } = await seed(request);
  await goToData(page, slug, ["Troca de joia"]);
  await expect(page.getByLabel("Seu nome")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ficha de saúde" })).toHaveCount(0);
  await fillCustomer(page, { name: "Paula Souza", phone: uniquePhone() });
  await consent(page);
  await confirm(page);
  await expect(page.getByRole("heading", { name: "Agendamento confirmado" })).toBeVisible();
});

test("ficha opcional: aparece com Pular, e pular agenda sem respostas", async ({ page, request }) => {
  const { slug } = await seed(request);
  await goToData(page, slug, ["Piercing tragus"]);
  await expect(ficha(page)).toBeVisible();
  await expect(ficha(page).getByRole("button", { name: "Pular" })).toBeVisible();
  await ficha(page).getByRole("button", { name: "Pular" }).click();
  await expect(ficha(page)).toContainText("Você pulou a ficha de saúde");
  await fillCustomer(page, { name: "Paula Souza", phone: uniquePhone() });
  await consent(page);
  await confirm(page);
  await expect(page.getByRole("heading", { name: "Agendamento confirmado" })).toBeVisible();
  expect(await listBookings(request, slug)).toHaveLength(1);
});

test("ficha obrigatória: sem Pular e sem responder o agendamento não é criado", async ({ page, request }) => {
  const { slug } = await seed(request);
  await goToData(page, slug, ["Piercing hélix"]);
  await expect(ficha(page)).toBeVisible();
  await expect(ficha(page).getByRole("button", { name: "Pular" })).toHaveCount(0);
  await fillCustomer(page, { name: "Paula Souza", phone: uniquePhone() });
  await consent(page);

  // Sem a autorização da ficha, o erro aparece no próprio campo.
  await confirm(page);
  await expect(page.getByText("Marque a caixa para autorizar o registro dos seus dados de saúde.")).toBeVisible();
  expect(await listBookings(request, slug)).toHaveLength(0);

  // Com a autorização mas sem responder a pergunta obrigatória, o servidor recusa e o erro cai na pergunta.
  await ficha(page).getByLabel(/Autorizo o registro/).check();
  await confirm(page);
  await expect(ficha(page).getByText("Resposta obrigatória.")).toBeVisible();
  expect(await listBookings(request, slug)).toHaveLength(0);

  await ficha(page).getByRole("group", { name: /Tem alergia/ }).getByRole("button", { name: "Não" }).click();
  await confirm(page);
  await expect(page.getByRole("heading", { name: "Agendamento confirmado" })).toBeVisible();
  expect(await listBookings(request, slug)).toHaveLength(1);
});

test("dois serviços com a mesma pergunta: ela aparece uma vez e não há Pular", async ({ page, request }) => {
  const { slug } = await seed(request);
  await goToData(page, slug, ["Piercing hélix", "Piercing tragus"]);
  await expect(ficha(page).getByText("Tem alergia?")).toHaveCount(1);
  await expect(ficha(page).getByText("Cicatriza bem?")).toBeVisible();
  await expect(ficha(page).getByText("Observações")).toBeVisible();
  await expect(ficha(page).getByRole("button", { name: "Pular" })).toHaveCount(0);
});

test("cliente novo preenche e a equipe vê a ficha; telefone que já existia fica pendente até importar", async ({ page, request }) => {
  test.setTimeout(240_000);
  const { slug } = await seed(request);
  const phone = uniquePhone();

  // 1) Cliente novo: as respostas entram direto na ficha.
  await goToData(page, slug, ["Piercing hélix"]);
  await fillCustomer(page, { name: "Marina Costa", phone });
  await ficha(page).getByRole("group", { name: /Tem alergia/ }).getByRole("button", { name: "Sim" }).click();
  await ficha(page).getByPlaceholder("Qual?").fill("Látex");
  await ficha(page).getByLabel(/Autorizo o registro/).check();
  await consent(page);
  await confirm(page);
  await expect(page.getByRole("heading", { name: "Agendamento confirmado" })).toBeVisible();

  await loginAs(page, request, slug);
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "/painel/clientes");
  await page.getByRole("link", { name: /Marina Costa/ }).first().click();
  const section = page.getByRole("region", { name: "Ficha de anamnese" });
  await expect(section).toContainText("Látex");

  // 2) Outra pessoa agenda com o mesmo telefone e responde diferente: nada muda na ficha, fica pendente.
  await page.context().clearCookies();
  await page.setViewportSize({ width: 390, height: 844 });
  const slot = await goToData(page, slug, ["Piercing hélix"]);
  await fillCustomer(page, { name: "Outra Pessoa", phone });
  await ficha(page).getByRole("group", { name: /Tem alergia/ }).getByRole("button", { name: "Não" }).click();
  await ficha(page).getByLabel(/Autorizo o registro/).check();
  await consent(page);
  await confirm(page);
  await expect(page.getByRole("heading", { name: "Agendamento confirmado" })).toBeVisible();

  await loginAs(page, request, slug);
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "/painel/clientes");
  await page.getByRole("link", { name: /Marina Costa/ }).first().click();
  await expect(page.getByRole("region", { name: "Ficha de anamnese" })).toContainText("Látex");

  // O detalhe do agendamento mostra a ficha pendente; importar atualiza a ficha do cliente.
  await open(page, `/painel?data=${saoPauloDate(slot.startsAt)}`);
  await page.getByRole("button", { name: new RegExp(`^${slot.time}, `) }).click();
  const note = page.getByRole("region", { name: "Ficha de saúde do agendamento" });
  await expect(note).toContainText("aguardando importação");
  await note.getByRole("button", { name: "Importar para a ficha" }).click();
  await expect(page.getByText("Ficha atualizada com as respostas do cliente.").first()).toBeVisible();
  await expect(note).toContainText("preenchida pelo cliente");

  await open(page, "/painel/clientes");
  await page.getByRole("link", { name: /Marina Costa/ }).first().click();
  await expect(page.getByRole("region", { name: "Ficha de anamnese" })).not.toContainText("Látex");
});
