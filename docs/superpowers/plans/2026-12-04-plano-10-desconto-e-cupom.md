# Plano 10: preço combinado por estabelecimento e cupom de desconto

> Só planejamento. Nada aqui foi implementado. Implementar em dois PRs (10A e 10B), cada um
> com merge só depois do OK do Ricardo, backup do banco antes do deploy e testes de fluxo depois.

## 1. Objetivo

Hoje não há como cobrar de um estabelecimento menos que o preço do plano. Caso real: uma cliente
pediu para fechar por cerca de **R$ 55,00/mês durante 1 ano** (o Profissional custa R$ 69,90).

- **10A, Preço combinado (admin):** na ficha do estabelecimento, o admin define um preço
  especial (ex.: R$ 55,00) ou um percentual por um período. Vale para cartão (Mercado Pago e
  Stripe) e para Pix/boleto, volta sozinho ao preço do plano no fim e fica registrado.
- **10B, Cupom com código:** o admin cria cupons (ex.: `ANO55`, ou 20% por 12 meses) com
  validade e limite de usos; o dono digita o código em "Plano e faturas". Usa o mesmo núcleo
  do 10A.

## 2. Como a cobrança funciona hoje (o que limita a solução)

Lido no código em `main` (5fa64d4):

| Caminho | Onde o valor nasce | Onde é conferido |
|---|---|---|
| Cartão MP | `reserveSubscription` grava `billing_subscriptions.priceCents = plan.priceCents`; `createSubscription` manda `transaction_amount` | `validateSubscriptionIdentity` (valor exato), `reconcile-invoice.ts` (linhas 23, 35, 37: "Valor de fatura inválido"), `reconcile-subscription.ts`, `recover-subscription.ts` |
| Cartão Stripe | `createStripeSubscription` usa `price_data.unit_amount = reserved.priceCents` | `stripe/reconcile.ts`: `unit_amount === priceCents` e `invoice.total === priceCents` |
| Pix/boleto MP | `reserveCharge` grava `amountCents = plan.priceCents` | pagamento conferido contra `billing_charges.amountCents` |
| Pix/boleto Stripe | `stripe/charges.ts` usa `reserved.amountCents` | `intent.amount === charge.amountCents` |
| Troca de plano | `change-plan.ts`: aumento atualiza o valor remoto na hora; redução fica em `scheduledPlanId` e `applyScheduledPlanChanges` aplica 1 dia antes da próxima cobrança | mesmo `priceCents` |
| MRR (admin) | `platform/metrics.ts` soma `plans.priceCents` dos ativos | n/a |

Consequências:

1. **Não dá para dar desconto pelo painel do Mercado Pago nem da Stripe.** A fatura chegaria
   com valor diferente do `priceCents` guardado e seria recusada ("Valor de fatura inválido").
2. O valor guardado (`priceCents`) é uma **foto**. É isso que torna a solução segura: as
   validações continuam idênticas, só a foto passa a ser o **preço efetivo**.
3. Mudar o valor de uma assinatura de cartão já existe (`updateRemoteAmount` e
   `updateStripeAmount`), e esse é o caminho que vamos reaproveitar.
4. Risco conhecido: se o valor local mudar enquanto uma fatura do valor antigo ainda estiver
   aberta (em análise ou em nova tentativa), a conciliação dessa fatura falha. A solução abaixo
   **nunca troca o valor com fatura em aberto** (regra S3).

## 3. Decisões (recomendação; o Ricardo confirma antes de codar)

| # | Pergunta | Recomendação |
|---|---|---|
| D1 | "12 meses" conta a partir de quando? | **De 12 cobranças a partir do primeiro pagamento com desconto.** Antes do 1º pagamento o desconto fica "aguardando". Admin também pode escolher uma data fixa de fim. |
| D2 | O dono troca de plano com desconto ativo | **Preço fixo (R$ 55)** vale só para o plano em que foi dado: ao trocar, o dono vê o aviso "o preço combinado termina com a troca" e precisa confirmar. **Percentual** acompanha a troca, se o novo plano for elegível. |
| D3 | Acumular desconto | **Não.** Um desconto ativo por estabelecimento. Admin pode substituir (com confirmação); cupom não substitui preço combinado. |
| D4 | Teto e piso | O preço efetivo **nunca passa do preço do plano** (`min`) e **nunca fica abaixo de R$ 5,00** (conferir no sandbox o mínimo aceito pelo MP e pela Stripe para assinatura e Pix). |
| D5 | Teste grátis | Pode aplicar cupom durante o teste; o teste não muda. A 1ª cobrança já sai com desconto. |
| D6 | Aviso de fim do desconto | **Sim:** aviso no "Plano e faturas" desde 30 dias antes e e-mail 15 dias antes ("seu preço volta a R$ 69,90 em 04/12/2027"). Transparência com o cliente (CDC). |
| D7 | Cancelou o cartão e voltou | O desconto continua até o fim original; não reinicia nem estende. |
| D8 | Cupom só para cliente novo? | Opção por cupom (`somente_novos`): "novo" = nunca pagou nada (sem fatura aprovada nem Pix pago). |
| D9 | Arredondamento do percentual | Centavo mais próximo, meio para cima (20% de R$ 69,90 = R$ 55,92). |
| D10 | App Android (Google Play) | Campo de cupom e preços com desconto **ficam escondidos no app**, como já é feito com preços (`HIDE_IN_APP`). |

Exemplo do caso real: Profissional R$ 69,90 → preço combinado R$ 55,00 por 12 cobranças =
R$ 660,00 no ano, R$ 178,80 de desconto (~21%).

## 4. Desenho técnico

### 4.1 Banco (migrations aditivas: só tabelas e colunas novas e anuláveis)

**Migration 0045 (10A): `billing_discounts`** (por estabelecimento, com RLS)

| Coluna | Tipo | Observação |
|---|---|---|
| id | uuid pk | |
| tenant_id | uuid fk tenants on delete cascade | RLS `tenant_isolation` |
| source | text `admin` \| `coupon` | |
| coupon_id | uuid null (FK entra na 0046) | |
| kind | text `fixed_price` \| `percent` | `amount_off` fica para depois, se precisar |
| value | int | centavos (`fixed_price`) ou percentual inteiro 1–90 (`percent`) |
| plan_id | uuid null | preenchido em `fixed_price` (D2) |
| months | int null | 1–36 (D1) |
| first_charge_at | timestamptz null | gravado no 1º pagamento com desconto |
| ends_at | timestamptz null | `first_charge_at + months`, ou data fixa escolhida pelo admin |
| status | text `active` \| `ended` \| `revoked` | |
| reason | text | motivo (obrigatório no admin, até 300 caracteres) |
| created_by | uuid null | admin ou dono |
| created_at, ended_at | timestamptz | |
| ended_reason | text null | `expired` \| `revoked` \| `plan_changed` \| `replaced` |

- Índice único parcial: `(tenant_id) where status = 'active'` (D3, à prova de corrida).
- Checks: `value > 0`; `percent` → `value <= 90`; `fixed_price` → `plan_id not null`.
- Colunas novas anuláveis: `billing_subscriptions.discount_id`, `billing_charges.discount_id`
  (rastreio de qual desconto gerou o valor; nada passa a depender delas para validar).
- RLS escrita à mão no fim do SQL (ENABLE/FORCE + policy `tenant_isolation` em `app.tenant_id`),
  igual às migrations anteriores.

**Migration 0046 (10B): `billing_coupons`** (da plataforma, sem tenant: lida só pela conexão
do dono do banco depois de `requireSuperAdminSession()`, como `plans`)

| Coluna | Observação |
|---|---|
| id, code (único, guardado em MAIÚSCULAS, `^[A-Z0-9-]{3,24}$`) | |
| kind, value, months | mesma regra do desconto |
| plan_codes text[] null | null = todos os planos |
| valid_from, valid_until | janela para resgatar |
| max_redemptions int null, redemptions int default 0 | |
| new_customers_only boolean | D8 |
| active boolean, note, created_by, created_at | |

- FK `billing_discounts.coupon_id → billing_coupons.id`.
- Índice único `(coupon_id, tenant_id)` em `billing_discounts`: o mesmo estabelecimento não
  resgata o mesmo cupom duas vezes.

### 4.2 Núcleo: `src/server/billing/effective-price.ts` (novo, função pura + leitura)

```ts
// pura, testável sem banco
export function applyDiscount(planPriceCents: number, discount: DiscountRow | null, planId: string, at: Date): { priceCents: number; discountId: string | null }
// com banco
export async function effectivePrice(tx, tenantId: string, planId: string, at: Date)
```

Regras: desconto `active`; `fixed_price` só se `plan_id === planId`; se `ends_at` existe, vale
quando `at < ends_at`; resultado = `clamp(calculado, PISO, planPriceCents)` (D4).

**Regra de ouro:** todo lugar que hoje lê `plan.priceCents` para cobrar passa a chamar
`effectivePrice`. As validações continuam comparando com a foto guardada e não mudam.

### 4.3 Pontos de código alterados (lista fechada)

| Arquivo | Mudança |
|---|---|
| `create-subscription.ts` (`reserveSubscription`) | `priceCents` = preço efetivo na data da 1ª cobrança; grava `discount_id` |
| `stripe/checkout.ts` | nada além de usar `reserved.priceCents` (já usa) |
| `charges.ts` (`reserveCharge`) e `stripe/charges.ts` | `amountCents` = preço efetivo no início do período que o Pix compra (`paidUntil` ou agora); grava `discount_id` |
| `change-plan.ts` | `changePlan`: direção (aumento/redução) continua pelo preço de tabela; valor remoto e local = preço efetivo do plano novo; D2 (fixo termina com aviso). `applyScheduledPlanChanges`: mesmo ajuste |
| `cycle.ts` | chama o novo `syncDiscountedPrices` depois de `applyScheduledPlanChanges` |
| novo `discount-sync.ts` | ver 4.4 |
| novo `discounts.ts` | conceder, revogar, encerrar, marcar `first_charge_at` |
| conciliação de fatura/pagamento aprovado (MP, Stripe, Pix) | ao aprovar a 1ª cobrança com `discount_id`, grava `first_charge_at` e `ends_at` (idempotente) |
| `platform/metrics.ts` | MRR soma o preço efetivo de hoje, não o de tabela |
| `queries.ts` / `plan-summary.ts` | devolve desconto ativo, preço efetivo, data de fim e aviso de fim (D6) |
| `assinatura/page.tsx` e `actions.ts` | exibição (4.6) e, no 10B, formulário de cupom |
| `admin/estabelecimentos/[id]/page.tsx` + componente novo `discount-card.tsx` | card "Preço combinado" |
| novo `admin/cupons` (10B) | lista e criação de cupons |
| `export/agenda.ts` | inclui os descontos do estabelecimento na exportação de dados do dono |
| `e2e/seed.ts` | opção para semear desconto e cupom |

Não muda: `subscription-validation.ts`, `reconcile-invoice.ts`, `stripe/reconcile.ts`,
`verify-payment.ts`. Continuam conferindo contra a foto, que agora já nasce certa.

### 4.4 Sincronização do valor do cartão (`syncDiscountedPrices`)

Para cada assinatura `authorized` de estabelecimento `active`:

1. `next = paidThrough(faturas)` (data da próxima cobrança; sem nada pago, usar a data
   informada pelo provedor e, faltando ela, não mexer).
2. `esperado = effectivePrice(tenant, subscription.planId, next)`. Usar o plano **da
   assinatura**, não o do tenant, para não mudar o comportamento atual da troca de plano feita
   pelo admin (ver item 8).
3. Se `esperado === subscription.priceCents`, não faz nada.
4. **S3:** se há fatura dessa assinatura em aberto (não aprovada e não encerrada: pendente,
   em análise ou recusada aguardando nova tentativa), pula e tenta na próxima rodada.
5. Atualiza **primeiro no provedor** (`updateRemoteAmountFor`, que já existe) e **depois** no
   banco, numa transação: `priceCents`, `discount_id` e audit `billing.price_synced`
   `{from, to, reason: discount_started|discount_ended|discount_revoked}`.
6. Falha no provedor: conta `failed`, nada muda no banco. Se faltar menos de 1 dia para `next`
   e ainda não sincronizou, grava `billing.price_sync_late` e mostra em /admin/pagamentos.
7. Idempotente: rodar duas vezes não chama o provedor de novo.

Disparo: pelo ciclo de cobrança (cron já existente) e também **na hora** em que o admin
concede ou revoga um desconto, ou o dono resgata um cupom (melhor esforço; se falhar, o ciclo
resolve).

O fim do desconto é automático: depois que a última cobrança com desconto é paga, `next` passa
de `ends_at`, o esperado volta ao preço do plano e a sincronização atualiza o provedor antes da
cobrança seguinte. Um job encerra (`status = ended`, `ended_reason = expired`) os descontos com
`ends_at <= agora`.

### 4.5 Cupom: resgate (10B)

Ação de servidor `redeemCouponAction` (só dono, nunca em sessão de suporte):

1. Limite de tentativas: 5 por estabelecimento/hora e 20 por IP/hora (`createRateLimiter`).
2. Normaliza o código (trim, maiúsculas); formato inválido → mesma mensagem genérica.
3. Transação com `pg_advisory_xact_lock(hashtext(tenantId))`:
   cupom ativo, dentro da janela, plano elegível, `new_customers_only` respeitado, sem desconto
   ativo (D3), sem resgate anterior do mesmo cupom;
   `update billing_coupons set redemptions = redemptions + 1 where id = ? and (max_redemptions is null or redemptions < max_redemptions) returning id`
   (se não voltar linha, esgotou); insere `billing_discounts` (`source = coupon`); audit
   `billing.coupon_redeemed`.
4. Depois da transação: tenta sincronizar o cartão (4.4).
5. Mensagens: sucesso "Cupom aplicado: R$ 55,92/mês por 12 meses"; erro sempre genérico
   ("Cupom inválido ou expirado"), sem dizer se o código existe.

### 4.6 Telas

**Admin, ficha do estabelecimento, card "Preço combinado"**
- Vazio: "Sem preço combinado. Cobra o preço do plano (R$ 69,90)." + botão "Combinar preço".
- Formulário: tipo (preço fixo / percentual), valor, duração (12 cobranças / data de fim),
  motivo (obrigatório), prévia ao vivo "Vai cobrar R$ 55,00/mês por 12 cobranças; economia de
  R$ 178,80; depois volta a R$ 69,90".
- Ativo: valor, origem (admin ou cupom X), início, fim (ou "aguardando o 1º pagamento"),
  situação do cartão ("valor no provedor: R$ 55,00 ✓" ou "sincronização pendente"), botão
  "Encerrar" com confirmação.
- Erros: valor acima do plano, abaixo do piso, percentual fora de 1–90, sem motivo.

**Admin, /admin/cupons (10B):** lista (código, desconto, usos `3/10`, validade, situação),
criação, desativação (não apaga; resgates feitos continuam valendo).

**Dono, Plano e faturas**
- Card do plano: `~~R$ 69,90~~ R$ 55,00/mês` + "Preço especial até 04/12/2027".
- Aviso a partir de 30 dias do fim: "Seu preço especial termina em 04/12/2027. A partir daí,
  R$ 69,90/mês."
- Botão "Assinar" e painel do Pix já mostram o valor com desconto.
- Troca de plano com preço fixo: aviso antes de confirmar (D2).
- 10B: link "Tem um cupom?" que abre o campo (fechado por padrão; só aparece se houver cupom
  ativo na plataforma e o estabelecimento não tiver desconto); estados de sucesso e erro.
- Histórico: cada pagamento mostra o valor realmente cobrado (já é assim).
- App Android: nada disso aparece (D10).

## 5. Ordem de implementação (sem quebrar o que existe)

**10A, preço combinado** (branch `claude/plano-10a-preco-combinado`)
0. Ler o guia do Next.js em `node_modules/next/dist/docs/` (AGENTS.md) para server actions e formulários antes de mexer nas telas.
1. Testes novos do núcleo (`applyDiscount`) escritos primeiro, falhando.
2. Migration 0045 + schema Drizzle + RLS; `pnpm db:generate --name preco_combinado`;
   conferir o SQL gerado à mão; teste de RLS.
3. `effective-price.ts` e `discounts.ts`.
4. Trocar `plan.priceCents` por `effectivePrice` em assinatura, Pix MP e Pix Stripe.
5. `first_charge_at` na aprovação do 1º pagamento.
6. `discount-sync.ts` + ligar no `cycle.ts`.
7. `change-plan.ts` (D2).
8. Admin: card, ações e audit. Dono: exibição. MRR. Exportação.
9. Rodar tudo (6.1), screenshots (6.3), revisão de código, PR. **Merge só com OK.**

**10B, cupom** (branch `claude/plano-10b-cupom`, a partir de `main` com 10A já em produção)
1. Testes do resgate primeiro.
2. Migration 0046 + FK + índice único.
3. Admin /admin/cupons; resgate no dono; limite de tentativas.
4. Testes, screenshots, PR. **Merge só com OK.**

Princípios que valem para os dois:
- Migration só aditiva: o código antigo continua funcionando com o banco novo (reverter o
  código não exige reverter o banco).
- Sem desconto cadastrado, todo cálculo devolve exatamente o preço do plano, e os testes atuais
  têm que passar **sem nenhuma alteração**. Esse é o teste de regressão principal.
- Nenhuma validação de valor fica mais frouxa.
- Commits pequenos, um assunto por commit.

## 6. Testes

### 6.1 Automáticos (obrigatórios antes do PR)

Comandos: `pnpm typecheck`, `pnpm lint`, `pnpm test` (PGlite), `pnpm test:pg` (Postgres de
verdade), `pnpm build`, Playwright e2e das telas novas + suítes `admin-*`, `full-flow`.

**Núcleo (`tests/billing/effective-price.test.ts`)**, em tabela:
- sem desconto → preço do plano;
- fixo R$ 55 no Profissional → 5500; fixo em outro plano → preço do plano;
- fixo acima do plano (ex.: R$ 55 depois de ir para o Essencial R$ 39,90) → 3990;
- percentual 20% de 6990 → 5592 (D9); 33% de 3990 → 2667 (arredondamento);
- abaixo do piso → piso;
- `ends_at` exatamente igual à data → preço cheio; 1 ms antes → desconto;
- aguardando 1º pagamento (`ends_at` null) → desconto; revogado/encerrado → cheio.

**Cartão MP (`create-subscription.test.ts`, `change-plan.test.ts`, novo `discount-sync.test.ts`)**
- corpo do POST `/preapproval` com `transaction_amount: 55` e foto 5500;
- resposta do MP com 69,90 para assinatura de 55 → recusada (a validação continua estrita);
- fatura de 55 concilia; fatura de 69,90 com foto 5500 → "Valor de fatura inválido";
- sincronização: fim do desconto → PUT 69,90 e depois foto 6990 + audit; com fatura em aberto
  → não chama o provedor; falha do provedor → banco intacto; segunda rodada → sem chamada;
- concessão no meio do ciclo → PUT 55 na hora, sem fatura em aberto.

**Cartão Stripe (`tests/billing/stripe/*`)**
- checkout com `unit_amount: 5500`; `updateStripeAmount` chamado na sincronização;
- `invoice.total` 5500 concilia; 6990 com foto 5500 recusa.

**Pix/boleto MP e Stripe (`charges.test.ts`, `stripe/charges.test.ts`)**
- reserva com 5500 e `discount_id`; período que começa depois de `ends_at` → 6990;
- Pix gerado com desconto e pago depois do fim → aceito com o valor do próprio Pix.

**Troca de plano com desconto**
- aumento com preço fixo → desconto encerrado (`plan_changed`), valor do plano novo cheio;
- aumento com percentual → plano novo com percentual;
- redução marcada → `applyScheduledPlanChanges` aplica o preço efetivo.

**Admin, MRR, RLS, exportação**
- conceder/encerrar exige super admin; motivo obrigatório; audit gravado;
- dois descontos ativos ao mesmo tempo → bloqueado pelo índice (`test:pg`);
- MRR com um estabelecimento a R$ 55 soma 5500;
- outro estabelecimento não lê `billing_discounts` alheio (RLS);
- exportação inclui o desconto.

**Cupom (10B)**
- resgate válido; código em minúsculas; com espaços; expirado; inativo; plano não elegível;
  `new_customers_only` com histórico pago; segundo resgate do mesmo estabelecimento;
- corrida: 2 resgates simultâneos com `max_redemptions = 1` → só um passa (`test:pg`);
- limite de tentativas; sessão de suporte e não dono → bloqueado;
- mensagem de erro igual para código inexistente e expirado.

**Regressão:** todas as suítes atuais passando sem editar nenhum teste existente.

### 6.2 E2E (Playwright, provedores simulados)
- `admin-preco-combinado.spec.ts`: admin combina R$ 55 por 12 cobranças → ficha mostra ativo →
  dono vê R$ 55 no plano e no Pix → admin encerra → dono volta a ver R$ 69,90.
- `cupom.spec.ts` (10B): admin cria `ANO55` → dono resgata → preço atualizado; código inválido
  → mensagem genérica; no modo app o campo não aparece.

### 6.3 Screenshots para conferência da interface (enviar ao Ricardo antes do PR)

Tiradas com Playwright em `deviceScaleFactor: 2`, em **celular (390×844)** e **computador
(1280×800)**, **tema claro e escuro**:

| # | Tela | Estado |
|---|---|---|
| A1 | Ficha do estabelecimento | card sem preço combinado |
| A2 | | formulário aberto com prévia do valor |
| A3 | | erro de validação (valor acima do plano, sem motivo) |
| A4 | | preço combinado ativo, cartão sincronizado |
| A5 | | "aguardando 1º pagamento" e "sincronização pendente" |
| A6 | | confirmação de encerrar |
| C1 | /admin/cupons (10B) | vazio, com cupons, criação, cupom esgotado/desativado |
| D1 | Plano e faturas (dono) | teste grátis com desconto |
| D2 | | cartão ativo com preço riscado e data de fim |
| D3 | | aviso de fim próximo (30 dias) |
| D4 | | depois do fim (preço cheio, sem resto de desconto) |
| D5 | | painel Pix com valor com desconto |
| D6 | | aviso na troca de plano com preço fixo |
| D7 | | (10B) campo de cupom: fechado, aberto, erro, sucesso |
| D8 | | modo app Android: nada de preço/cupom |

Conferir em cada print: nada cortado ou saindo da tela, valores longos (R$ 1.234,56)
quebrando bem, contraste no escuro, alvos de toque com pelo menos 44 px, texto em português
correto, valores e datas batendo com o banco semeado.

## 7. Testes de fluxo depois de concluído

**Sandbox (antes do merge, sem dinheiro real)**, conferindo pelo MCP do Mercado Pago e da
Stripe (somente leitura):

| Fluxo | Passos | Confere |
|---|---|---|
| F1 Cartão MP | admin combina R$ 55 → dono assina com usuário de teste | `ver_assinatura`: `transaction_amount` 55,00; 1ª fatura 55 no histórico; `first_charge_at` gravado |
| F2 Cartão Stripe | idem com gateway Stripe em modo teste | `ver_assinatura` Stripe: `unit_amount` 5500; fatura 55,00 |
| F3 Pix | dono gera Pix com desconto | valor 55,00; pago → acesso liberado por 1 mês |
| F4 Fim do desconto | em estabelecimento de teste, `ends_at` próximo e ciclo rodado | provedor muda para 69,90 antes da próxima cobrança; audit `billing.price_synced`; tela sem desconto |
| F5 Encerrar no meio | admin encerra | provedor volta para 69,90; sem fatura quebrada |
| F6 Troca de plano | com preço fixo e com percentual | D2 funcionando; aviso exibido |
| F7 Cupom (10B) | criar, resgatar, esgotar, código errado | contagem de usos; mensagens |

**Produção (depois do deploy, com OK do Ricardo)**
1. Backup do banco (comando preparado no Easypanel e confirmado pelo Ricardo).
2. Merge → autoDeploy → migration aplicada no start → `checar_sites` e saúde ok.
3. Aplicar o preço combinado da cliente real pela ficha.
4. Conferir pelo MCP (leitura) que a assinatura dela no provedor está em 55,00 e, na 1ª
   cobrança, que a fatura veio de 55,00 e foi conciliada.
5. Criar no Google Tasks os fluxos manuais para o Ricardo (como nos planos 7 e 8).

## 8. Riscos e cuidados

| Risco | Cuidado |
|---|---|
| Fatura antiga aberta quando o valor muda | S3: nunca sincroniza com fatura em aberto; teste específico |
| Provedor aceita a mudança e o banco falha | provedor primeiro, banco depois; a próxima rodada vê `esperado ≠ foto` e repete o PUT (idempotente: mesmo valor) |
| Desconto não sincronizado até a cobrança | alerta `price_sync_late` em /admin/pagamentos |
| Força bruta de código de cupom | limite de tentativas + erro genérico |
| Resgate acima do limite em corrida | `update ... where redemptions < max` + trava por estabelecimento |
| Rollback do código | migration aditiva; a foto `priceCents` continua válida para o código antigo; só o Pix voltaria a cobrar o preço cheio |
| Google Play | campo e preços escondidos no app |
| Já existente, fora deste plano | a troca de plano feita pelo admin (`platform/actions.ts`) muda só `tenants.planId` e não mexe no valor do cartão; a sincronização usa o plano da assinatura para não mudar isso sem querer. Tratar em item separado se o Ricardo quiser |

## 9. Fora do escopo

- Desconto em reais (`amount_off`) e cupom de "1º mês grátis".
- Cupons ou coupons nativos da Stripe ou do MP (iriam contra a validação estrita).
- Desconto para pagamento anual adiantado.

## 10. Enquanto isso (cliente atual)

Até o 10A estar em produção não há jeito seguro de cobrar R$ 55 no cartão (ver seção 2, item 1). Dá para
fechar a condição com ela agora e assinar depois do deploy do 10A (a cobrança já nasce em
55,00), ou ela segue no teste até lá.
