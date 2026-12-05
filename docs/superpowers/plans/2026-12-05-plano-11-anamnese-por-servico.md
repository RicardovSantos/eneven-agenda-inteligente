# Plano 11: Anamnese por serviço, preenchida pelo cliente no agendamento. Plano de implementação

> **Para quem executa:** use superpowers:executing-plans (ou subagent-driven-development). Os passos usam caixas `- [ ]`.

**Meta:** o dono cria modelos de ficha com nome, escolhe o modelo e a obrigatoriedade em cada serviço, e o cliente preenche as perguntas dos serviços escolhidos no agendamento público, sem risco de sobrescrever a ficha de outra pessoa.

**Arquitetura:** tabela `anamnesis_templates` (modelos), duas colunas em `services`, tabela `booking_anamnesis` (respostas presas ao agendamento). A junção e deduplicação das perguntas é código puro em `src/lib`. O servidor monta o formulário a partir dos serviços (o cliente nunca manda a lista de perguntas). Cliente criado pelo próprio agendamento: respostas entram direto na ficha; cliente que já existia: ficam pendentes e a equipe importa.

**Tecnologia:** Next.js 16.4.6 (ler `node_modules/next/dist/docs/` antes de tocar em telas e server actions, como pede o AGENTS.md), React 19, Drizzle + Postgres (PGlite nos testes, `tests/pg` com Postgres real), Vitest, Playwright.

**Desenho:** `docs/superpowers/specs/2026-12-05-anamnese-por-servico-design.md`.

## Restrições globais
- Migração **aditiva** (`drizzle/0047_*.sql`), sem apagar nem alterar coluna existente; tabelas novas com RLS (`app.tenant_id`) e `agenda_app` só com o necessário, como `0045`.
- Dado de saúde (LGPD): nunca ler nem mostrar ficha existente na página pública; nunca confiar na lista de perguntas vinda do navegador; consentimento obrigatório ao preencher; some do modo suporte.
- Os testes existentes de `tests/anamnesis`, `tests/panel`, `tests/billing` **não são editados** (só novos arquivos), salvo se um comportamento mudar de propósito, e então com justificativa no commit.
- Textos em português do Brasil; botões com área de toque mínima de 44 px; claro e escuro.
- Nada de push, merge ou deploy sem o OK do Ricardo. Backup do banco antes do deploy. **Antes de qualquer deploy, resolver a falta de memória da VPS** (o build de 05/12 derrubou o servidor).
- O CI (`.github/workflows/ci.yml`) roda `lint`, `typecheck`, `test` e `test:pg`: tudo deve passar localmente antes do PR.

## Foco da revisão (casos que o desenho implica e nenhuma tarefa cobre sozinha)
1. Telefone de um cliente existente digitado por outra pessoa: nada da ficha existente é lido nem alterado (Tarefa 6 e 7).
2. Dois modelos com a mesma pergunta mas opções diferentes: viram duas perguntas (Tarefa 2).
3. Serviço obrigatório misturado com serviço opcional: não aparece "Pular" (Tarefa 2 e 6).
4. Dono apaga/edita um modelo depois de existirem respostas: respostas antigas guardam o texto da época (Tarefa 3).
5. Interruptor geral desligado com serviços ligados a modelos: o site público não mostra formulário e não trava o agendamento (Tarefa 6).

## Mapa de arquivos
- Criar `drizzle/0047_anamnese_por_servico.sql` (+ snapshot), `src/lib/anamnesis-merge.ts`, `src/server/anamnesis/templates.ts`, `src/server/anamnesis/public-form.ts`, `src/server/anamnesis/booking-answers.ts`, `src/components/booking/anamnesis-step.tsx`, `src/components/settings/anamnesis-templates.tsx`.
- Modificar `src/db/schema.ts`, `src/server/anamnesis/index.ts`, `src/server/catalog/services.ts`, `src/app/painel/servicos/{page,actions}.tsx`, `src/components/catalog/services-screen.tsx`, `src/app/painel/configuracoes/anamnese/*`, `src/server/agenda/{customers,bookings}.ts`, `src/server/public/{schemas,booking}.ts`, `src/app/[slug]/actions.ts`, `src/components/booking/booking-flow.tsx`, `src/components/clients/anamnesis-section.tsx`, agendamento no painel, `src/server/export/agenda.ts`, `src/content/legal.ts`, `src/server/e2e/seed.ts`.
- Testes novos: `tests/anamnesis/{migration,merge,templates,service-link,public-form,booking-answers}.test.ts`, `tests/pg/anamnesis-templates.test.ts`, `tests/e2e/anamnese-por-servico.spec.ts`.

---

### Tarefa 1: Banco (migração e esquema)

**Arquivos:** modificar `src/db/schema.ts`; criar `drizzle/0047_anamnese_por_servico.sql`; teste `tests/anamnesis/migration.test.ts`.

**Produz:** `anamnesisTemplates`, `bookingAnamnesis` (tabelas), `services.anamnesisTemplateId`, `services.anamnesisRequired`.

- [ ] **Passo 1: teste que falha** (`migration.test.ts`, com `createTestDb`): (a) tenant com `anamnesis_settings` ligada e campos do modelo atual passa a ter 1 template chamado "Ficha padrão" com os mesmos campos; (b) tenant sem settings não ganha template; (c) `services.anamnesis_required` é `false` e `anamnesis_template_id` é nulo nos serviços existentes; (d) inserir `booking_anamnesis` para o mesmo `booking_id` duas vezes falha (único); (e) apagar o agendamento apaga a linha de `booking_anamnesis`; (f) dois templates com o mesmo nome (sem diferenciar maiúsculas) no mesmo salão falham.
- [ ] **Passo 2: rodar e ver falhar** (`pnpm exec vitest run tests/anamnesis/migration.test.ts`).
- [ ] **Passo 3: esquema.** Em `schema.ts`: `anamnesisTemplates(id, tenantId, name text, fields jsonb, createdAt, updatedAt)` com índice único `(tenant_id, lower(name))` e check de nome (1 a 60 caracteres); `services.anamnesisTemplateId uuid` com chave estrangeira composta `(tenant_id, anamnesis_template_id)` → `anamnesis_templates (tenant_id, id)` (precisa de `unique(tenantId, id)` no template), `onDelete: restrict`; `services.anamnesisRequired boolean notNull default false` com check "obrigatória só com modelo"; `bookingAnamnesis(id, tenantId, bookingId, customerId, answers jsonb, skipped boolean, consentAt timestamptz null, importedAt timestamptz null, importedByUserId uuid null → users set null, createdAt)`, único em `booking_id`, chaves compostas com cascata para `bookings` e `customers`, check "pulada não tem respostas nem consentimento".
- [ ] **Passo 4: gerar** `pnpm db:generate --name anamnese_por_servico`; no SQL gerado, acrescentar à mão: cópia dos modelos atuais (`insert into anamnesis_templates ... select ..., 'Ficha padrão', fields from anamnesis_settings where jsonb_array_length(fields) > 0`), `REVOKE/GRANT/ENABLE+FORCE ROW LEVEL SECURITY` e a política `tenant_isolation` das duas tabelas novas (mesmo molde de `0045`). `agenda_app` recebe SELECT, INSERT, UPDATE, DELETE nas duas (as telas gravam).
- [ ] **Passo 5: testes passam**; `pnpm typecheck`.
- [ ] **Passo 6: commit** `feat(anamnese): modelos, vínculo com serviços e respostas por agendamento (tabelas)`.

### Tarefa 2: Junção e deduplicação (código puro)

**Arquivos:** criar `src/lib/anamnesis-merge.ts`; teste `tests/anamnesis/merge.test.ts`.

**Produz:**
- `questionKey(field: AnamnesisField): string` (rótulo normalizado sem acento, minúsculo, + tipo + opções ordenadas).
- `answerKey(a: { label: string; type: FieldType }): string` (rótulo normalizado + tipo).
- `mergeTemplates(templates: Array<{ fields: AnamnesisField[] }>): AnamnesisField[]` (ordem dos modelos, depois dos campos; mesma `questionKey` vira uma pergunta; `required` vira verdadeiro se qualquer um exigir; ids únicos: colisão de id com pergunta diferente ganha sufixo `_2`, `_3`).
- `mergeAnswersIntoRecord(existing: AnamnesisAnswer[], incoming: AnamnesisAnswer[]): AnamnesisAnswer[]` (casa por `answerKey`; a nova substitui, o resto entra no fim).

- [ ] **Passo 1: testes que falham** (nomes e asserções): `une perguntas iguais em uma só`; `perguntas de mesmo texto com opções diferentes continuam duas`; `obrigatória se qualquer modelo exigir`; `ids em colisão ganham sufixo e continuam únicos`; `ordem estável pela ordem dos modelos`; `mergeAnswersIntoRecord substitui pela mesma pergunta e mantém as outras`; `acentos e maiúsculas não criam perguntas duplicadas`.
- [ ] **Passo 2 a 4:** rodar (falha), implementar, rodar (passa).
- [ ] **Passo 5: commit** `feat(anamnese): junção e deduplicação de perguntas`.

### Tarefa 3: Modelos no servidor

**Arquivos:** criar `src/server/anamnesis/templates.ts`; modificar `src/server/anamnesis/index.ts`; teste `tests/anamnesis/templates.test.ts`.

**Consome:** `parseFields`, `safeFields` (`src/lib/anamnesis.ts`), `mergeTemplates`.
**Produz:**
- `listTemplates(db, tenantId): Promise<Array<{ id; name; fields: AnamnesisField[]; usedBy: Array<{ id: string; name: string }> }>>`
- `saveTemplate(db, actor: PanelActor, input: { id?: string; name: string; fields: unknown }): Promise<{ id: string }>` (só proprietário; até 10 modelos; nome único sem diferenciar maiúsculas; usa `parseFields`).
- `deleteTemplate(db, actor, id): Promise<void>` (recusa e lista os serviços se estiver em uso).
- Compatibilidade: `getAnamnesisConfig` passa a devolver `fields` = `mergeTemplates` de todos os modelos (com um modelo, igual ao de hoje); `saveAnamnesisConfig({enabled, fields})` grava em `anamnesis_settings.enabled` e atualiza o modelo "Ficha padrão" (criando se não existir). `saveAnamnesis(db, actor, customerId, { answers, consent, templateId? })`: com `templateId`, valida só contra aquele modelo e **mescla** com a ficha existente por `mergeAnswersIntoRecord`; sem `templateId`, comportamento de hoje.

- [ ] **Passo 1: testes que falham:** só o proprietário salva/exclui; nome duplicado recusado; 11º modelo recusado; excluir modelo em uso recusa e cita os serviços; excluir modelo livre funciona; `getAnamnesisConfig` com dois modelos devolve a união sem repetir; salvar ficha com `templateId` preserva respostas de outras perguntas; isolamento entre salões.
- [ ] **Passo 2 a 4:** rodar (falha), implementar, rodar tudo de `tests/anamnesis` (os 16 testes antigos continuam passando sem edição).
- [ ] **Passo 5: commit** `feat(anamnese): modelos com nome (servidor)`.

### Tarefa 4: Modelo e obrigatoriedade no serviço

**Arquivos:** modificar `src/server/catalog/services.ts` (`ServiceInput`, `ServiceRow`, `saveService`, `listServices`), `src/app/painel/servicos/{page,actions}.ts(x)`, `src/components/catalog/services-screen.tsx`; teste `tests/anamnesis/service-link.test.ts` e novo caso e2e na Tarefa 9.

**Produz:** `ServiceInput.anamnesisTemplateId?: string | null` e `anamnesisRequired?: boolean`; `ServiceRow` com os dois campos. Regras: modelo precisa existir no salão; `anamnesisRequired` só vale com modelo (sem modelo grava `false`).

- [ ] **Passo 1: testes que falham:** vincular modelo ao serviço; modelo de outro salão recusado; `required` sem modelo vira `false`; trocar o modelo e limpar o modelo (fica nulo); `listServices` devolve os dois campos; serviços antigos continuam sem modelo.
- [ ] **Passo 2 a 4:** implementar. Na tela (`ServiceForm`): `Select` "Ficha de anamnese" (opção "Nenhuma" + modelos, só aparece com o módulo ligado e ao menos um modelo) e, abaixo, interruptor "Obrigatória para agendar" com a ajuda "Desligado: o cliente vê o botão Pular e preenche no local."; o interruptor só aparece com modelo escolhido. Ler a documentação do Next em `node_modules/next/dist/docs/` antes de editar a action.
- [ ] **Passo 5: commit** `feat(anamnese): modelo e obrigatoriedade por serviço`.

### Tarefa 5: Tela de modelos nas configurações

**Arquivos:** modificar `src/app/painel/configuracoes/anamnese/{page,actions}.ts(x)`, `src/components/settings/anamnesis-form.tsx` (separar o editor de campos em componente reutilizado); criar `src/components/settings/anamnesis-templates.tsx`.

- [ ] **Passo 1:** server actions `saveTemplateAction`, `deleteTemplateAction` (retornam `{ ok, error?, fieldErrors? }` como as ações atuais).
- [ ] **Passo 2:** a tela mostra o interruptor geral, a lista de modelos (nome, nº de perguntas, serviços que usam), botão "Novo modelo" (parte da sugestão inicial), editar e excluir (com confirmação; em uso, mostra a mensagem do servidor).
- [ ] **Passo 3:** teste de unidade da action (feliz, proprietário, erro de validação) em `tests/anamnesis/templates.test.ts`; verificação visual na Tarefa 9.
- [ ] **Passo 4: commit** `feat(anamnese): tela de modelos de ficha`.

### Tarefa 6: Formulário no agendamento público

**Arquivos:** criar `src/server/anamnesis/public-form.ts`, `src/server/anamnesis/booking-answers.ts`; modificar `src/server/agenda/customers.ts` (`upsertCustomer` passa a devolver `{ id: string; created: boolean }`), `src/server/agenda/bookings.ts` (`CreateBookingInput.afterCreate?: (tx: Db, ctx: { bookingId: string; customerId: string; customerCreated: boolean }) => Promise<void>`, chamado na mesma transação, depois de gravar os serviços), `src/server/public/{schemas,booking}.ts`, `src/app/[slug]/actions.ts`; testes `tests/anamnesis/public-form.test.ts` e `tests/anamnesis/booking-answers.test.ts`.

**Produz:**
- `getPublicAnamnesisForm(db, tenantId, serviceIds: string[]): Promise<{ fields: AnamnesisField[]; mustFill: boolean } | null>` (`null` se módulo desligado ou nenhum serviço com modelo; `mustFill` = algum serviço escolhido é obrigatório).
- Entrada do agendamento: `anamnesis?: { skipped: boolean; consent: boolean; answers: unknown }`.
- `saveBookingAnamnesis(tx, { tenantId, bookingId, customerId, customerCreated, form, input }): Promise<void>`: valida contra `form.fields` calculado no servidor; `skipped` só vale se `!form.mustFill`; com preenchimento exige `consent`; grava `booking_anamnesis`; se `customerCreated`, grava também `anamnesis_records` (consentimento e respostas, `filledByUserId` nulo) e marca `importedAt`; se o cliente já existia, deixa pendente (`importedAt` nulo). Nunca lê `anamnesis_records` de cliente existente.
- Ação pública `getAnamnesisFormAction(slug, serviceIds)` (valida entrada com zod, limite de tentativas do IP) devolve só `{ fields, mustFill } | null`.

- [ ] **Passo 1: testes que falham:** formulário `null` com módulo desligado; `null` sem modelo; união de dois modelos sem repetir; `mustFill` verdadeiro se algum obrigatório; obrigatório sem respostas recusa o agendamento (e nada é criado); pular recusado quando `mustFill`; pular permitido quando opcional (grava `skipped`); resposta de pergunta que não pertence ao formulário recusada; cliente novo ganha ficha direto; **cliente existente com ficha: respostas ficam pendentes e a ficha original não muda**; sem consentimento recusa; falha na ficha desfaz o agendamento (mesma transação).
- [ ] **Passo 2 a 4:** implementar; ligar em `bookPublic` (monta o formulário a partir de `input.serviceIds`, passa `afterCreate`).
- [ ] **Passo 5: tela.** `anamnesis-step.tsx` dentro do passo "Seus dados" de `booking-flow.tsx`: busca o formulário ao chegar no passo, mostra título "Ficha de saúde", texto de consentimento, perguntas, botão **Pular** (só se `!mustFill`), erros por campo no mesmo estilo dos "Seus dados", foco no primeiro erro, `aria-live`. Sem reconhecimento de cliente que volta.
- [ ] **Passo 6: commit** `feat(anamnese): cliente preenche a ficha no agendamento`.

### Tarefa 7: Equipe vê e importa

**Arquivos:** modificar `src/server/anamnesis/index.ts` (+ funções abaixo), `src/components/clients/anamnesis-section.tsx`, agendamento no painel (detalhe), `src/app/painel/clientes/anamnese-actions.ts`; teste em `tests/anamnesis/booking-answers.test.ts`.

**Produz:** `getBookingAnamnesis(db, actor, bookingId): Promise<{ status: "filled" | "skipped" | "pending_import" | "none"; answers: AnamnesisAnswer[] }>`; `importBookingAnamnesis(db, actor, bookingId): Promise<void>` (mescla na ficha com `mergeAnswersIntoRecord`, grava `consentAt` da submissão e `importedAt`; mesmas regras de acesso: módulo ligado, profissional só de clientes atendidos).

- [ ] **Passo 1: testes que falham:** profissional de outro cliente não vê; status `pending_import` aparece; importar mescla sem apagar outras respostas; importar duas vezes não duplica; sem módulo, recusa; modo suporte não vê.
- [ ] **Passo 2 a 4:** implementar e mostrar na ficha do cliente e no detalhe do agendamento ("Ficha: preenchida / pulada / pendente [Importar para a ficha]"). Na ficha do cliente, quando houver mais de um modelo, `select` "Preencher com o modelo".
- [ ] **Passo 5: commit** `feat(anamnese): equipe vê e importa a ficha enviada pelo cliente`.

### Tarefa 8: Exportação, exclusão e privacidade

**Arquivos:** `src/server/export/agenda.ts` (modelos e `booking_anamnesis`, sem ids de usuário), `src/content/legal.ts`, teste em `tests/anamnesis/booking-answers.test.ts` e `tests/panel/` novo arquivo se necessário.

- [ ] **Passo 1: testes que falham:** exportação inclui modelos e respostas do agendamento do próprio salão e não as de outro; apagar cliente apaga as respostas; apagar o agendamento apaga as respostas.
- [ ] **Passo 2 a 4:** implementar e ajustar a política de privacidade (o cliente também preenche a ficha de saúde ao agendar, o salão guarda para o atendimento). A versão da exportação **não muda** (o teste existente espera 6).
- [ ] **Passo 5: commit** `feat(anamnese): exportação, exclusão e política de privacidade`.

### Tarefa 9: Teste de ponta a ponta e telas

**Arquivos:** `src/server/e2e/seed.ts` (opção para criar modelos e vincular a serviços), `src/app/api/e2e/seed/route.ts` se necessário, `tests/e2e/anamnese-por-servico.spec.ts`.

- [ ] **Passo 1:** E2E 1: dono cria dois modelos, liga a dois serviços (um obrigatório, outro não) e deixa um terceiro sem modelo. E2E 2: cliente agenda só o serviço sem modelo (sem formulário); só o opcional (vê Pular, pula); só o obrigatório (sem Pular, erro ao tentar seguir vazio); os dois (perguntas juntas, sem Pular). E2E 3: cliente novo preenche; a equipe vê a ficha preenchida no painel. E2E 4: telefone de cliente existente: a ficha antiga não muda e aparece "pendente", equipe importa.
- [ ] **Passo 2:** capturas (390×844 e 1280×800, claro e escuro): modelos nas configurações, edição de serviço com o seletor, formulário no agendamento (opcional e obrigatório), ficha na agenda e no cliente. Olhar cada imagem, anotar defeitos, corrigir e repetir até limpar.
- [ ] **Passo 3: commit** `test(anamnese): E2E por serviço` (e correções encontradas, cada uma no seu commit).

### Tarefa 10: Verificação final

- [ ] `pnpm typecheck`, `pnpm lint` (só erros novos em `src/` e `tests/` contam; `.data/*.cjs` já falhava antes), `pnpm test` completo (rodar em segundo plano), `pnpm build`, `pnpm test:e2e` das anamneses e dos fluxos de agendamento e serviços (`booking.spec.ts`, `full-flow.spec.ts`, `anamnese.spec.ts`, `equipe-servicos-categorias.spec.ts`).
- [ ] `tests/pg/anamnesis-templates.test.ts` (RLS das duas tabelas e a chave composta serviço↔modelo) escrito junto da Tarefa 1; rodar com `TEST_DATABASE_URL` se houver Postgres disponível, senão o CI roda no PR.
- [ ] Relatar com honestidade o que não foi rodado. Sem push, merge ou deploy sem o OK do Ricardo.
