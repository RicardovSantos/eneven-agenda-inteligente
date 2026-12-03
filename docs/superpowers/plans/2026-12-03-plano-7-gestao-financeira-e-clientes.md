# Plano 7 — Gestão financeira e clientes (comissão, aniversariantes, melhores clientes, despesas, resumo)

Data: 03-12-2026 · Status: **planejamento, nada implementado** · Origem: comparação com o MinhaAgenda (HighEnd) feita em 03-12-2026 e decisões de Ricardo na mesma data.

## 1. Escopo

Entram (decidido por Ricardo):

1. **Comissão opcional** por profissional (o dono liga e desliga).
2. **Aniversariantes.**
3. **Melhores clientes.**
4. **Despesas.**
5. **Resumo financeiro simples.**

Ficam para depois, sem planejamento agora: comanda, produtos e estoque, pacotes e anamnese. O desenho abaixo não deve impedir nenhum deles.

Princípios (herdados do plano de 24-10): simples por padrão, tudo opcional vem **desligado**, o dono ativa e configura; receita só é "realizada" depois de marcada como atendida (previsão nunca vira receita); nenhuma automação de envio sem aprovação (aniversário abre a mensagem pronta no WhatsApp, o dono revisa e envia).

## 2. O que já existe no código (verificado em 03-12-2026)

- `bookings.status` já tem `completed` (Atendido), `no_show`, etc.; `bookings.totalCents` guarda o total. `completeBooking` em `src/server/agenda/panel-ops.ts` só troca o status.
- O Painel (`src/server/dashboard/overview.ts`) já soma `totalCents` dos `completed` como **receita realizada**, com ticket médio, faltas, top serviços e desempenho por profissional. O seletor de mês (`MonthSwitcher`) já existe.
- `booking_services` guarda cada serviço da reserva com preço (`priceCents`): serve de base para comissão por serviço.
- `professional_services` liga profissional a serviço: lugar natural para exceção de % por serviço.
- `customers`: nome, telefone, e-mail, observações. **Não há data de aniversário.** A lista de clientes já tem filtros (`LAPSED_DAYS` = sumidos).
- Sinal: tabela `booking_deposits` (já em produção). Parte do total chega online antes do atendimento.
- Padrão para configuração por salão: `deposit_settings` (uma linha por tenant). Padrão de tabela nova: `tenant_id` + FK composta `(tenant_id, id)` + RLS `tenant_isolation` + testes em `tests/pg`. Última migração: `0040_sinal_pagamento.sql`.
- Menu: `src/lib/panel-nav.ts` é estático por papel. Hoje: Agenda, Clientes, Serviços, Equipe, Painel, Configurações (no celular: Agenda, Clientes, Painel, Mais).

**Lacuna real (pequena):** o sistema não guarda o **valor efetivamente cobrado** (desconto/acréscimo) nem a **forma de pagamento**. Sem isso a comissão sairia sobre o preço de tabela e o resumo não separaria Pix/cartão/dinheiro.

## 3. Ordem de entrega (3 etapas, cada uma vira uma branch/PR)

| Etapa | Conteúdo | Por que nessa ordem |
|---|---|---|
| **7A** | Aniversariantes + Melhores clientes | Independente, rápida, sem módulo novo. Já faz parte do que foi aprovado em 24-10 (retorno e aniversário). |
| **7B** | Base financeira (valor cobrado, forma de pagamento, interruptores) + Comissões | A comissão é o primeiro consumidor da base. |
| **7C** | Despesas + Resumo financeiro | O resumo precisa de receita (7B), comissões (7B) e despesas. |

## 4. Etapa 7A — Aniversariantes e Melhores clientes

### Dados
- Migração `0041`: em `customers`, `birth_day smallint` e `birth_month smallint`, ambos nulos. Checks: mês 1–12, dia 1–31, os dois preenchidos ou os dois nulos. **Sem ano de nascimento** (menos dado pessoal, LGPD; o salão só precisa do dia).
- Sem tabela nova.

### Telas
- Formulário de cliente (`client-form-dialog`): campo opcional "Aniversário (dia e mês)". Ficha do cliente mostra o aniversário.
- **Aniversariantes:** novo filtro na lista de clientes ("Aniversariantes") com janela "hoje / esta semana / este mês", ordenado pelo próximo aniversário, e um cartão curto na Visão geral ("Aniversariantes da semana", só aparece se houver). Cada linha tem o botão **WhatsApp com mensagem pronta** (abre o `wa.me` com texto editável; o dono envia). Nenhum envio automático nesta etapa. O cupom automático de aniversário aprovado em 24-10 é outro recurso, fora deste plano.
- **Melhores clientes:** aba na área Clientes (só proprietário). Período: 90 dias, 12 meses ou tudo. Colunas: nome, atendimentos, valor gasto, ticket médio, última visita. Ordenar por gasto ou por visitas. Conta só `completed`; ignora faltas e cancelados. Usa o valor cobrado quando existir (7B) e `totalCents` antes disso.

### Regras
- 29/02 comemora em 28/02 nos anos não bissextos. Janela atravessa virada de ano (dezembro → janeiro). Dia "de hoje" calculado no fuso do salão (`tenants.timezone`).
- Permissão: proprietário e recepção veem aniversariantes; profissional (`staff`) não (ele só enxerga clientes que atendeu). Melhores clientes: só proprietário (tem valores).
- Índice sugerido em `bookings (tenant_id, customer_id, status)` se a consulta do ranking ficar lenta (medir antes).

### Testes
Unidade: janela de aniversário (29/02, virada de ano, fuso). Pg: ranking respeita RLS e ignora cancelados/faltas. Permissão: `staff` recebe "não encontrado".

## 5. Etapa 7B — Base financeira e Comissões

### 5.1 Interruptores por salão
Tabela `finance_settings` (uma linha por tenant, igual a `deposit_settings`): `commissions_enabled boolean default false`, `expenses_enabled boolean default false`, `ask_payment_on_complete boolean default false` (ou derivado dos dois primeiros, ver decisões). Tela em Configurações → **Financeiro** (só proprietário).

Menu: um único item **Financeiro** (proprietário), que só aparece se algum módulo estiver ligado, com abas Resumo · Despesas · Comissões. `navItemsFor` passa a receber essas flags. No celular o item entra em "Mais" (a barra inferior continua com 4 itens).

### 5.2 Valor cobrado e forma de pagamento
- Migração: em `bookings`, `charged_cents integer null`, `payment_method text null` (`cash | pix | debit | credit | other`), `completed_at timestamptz null`. Check `charged_cents >= 0`.
- **Compatível com o que existe:** receita realizada passa a ser `coalesce(charged_cents, total_cents)` dos `completed`. Reservas antigas continuam valendo igual.
- Fluxo "Atendido": se o salão ligou algum módulo financeiro, o toque abre uma folha curta com **valor cobrado** (já preenchido com o total) e **forma de pagamento** (opcional, lembra a última). Com os módulos desligados continua 1 toque, como hoje.
- **Sinal:** o que já foi pago online (`booking_deposits.status = 'approved'`) aparece como "já pago online"; o dono só informa a forma do restante. A receita não conta duas vezes: receita = valor cobrado; sinal é só informação de como entrou.
- Desfazer "Atendido" (`undoBookingStatus`): limpa cobrança e comissão **se** a reserva ainda não estiver num fechamento. Dentro de fechamento, bloquear com mensagem clara.

### 5.3 Comissões
Regra de cálculo (snapshot na hora do atendimento, decisão de projeto: mudar o % vale só para atendimentos futuros, como o salão pensa; custo: precisa de ação de "calcular anteriores" na ativação):
- `professionals.commission_percent smallint null` (0–100; nulo = sem comissão).
- `professional_services.commission_percent smallint null` (exceção por serviço; vence a regra do profissional).
- Ao marcar "Atendido" com módulo ligado: para cada linha de `booking_services`, `base = valor da linha × (charged_cents / total_cents)` (desconto rateado proporcionalmente), `comissão = base × %`. Soma das linhas, arredondada em centavos (meio para cima). Grava `bookings.commission_cents`.
- Botão "Calcular atendimentos do mês" ao ativar (usa os % atuais; só reservas `completed` sem comissão e sem fechamento).

Fechamento:
- Tabelas `commission_closings` (id, tenant_id, professional_id, period_start, period_end, gross_cents, commission_cents, advances_cents, net_cents, paid_at, paid_method, note, created_by) e `commission_advances` (vales: id, tenant_id, professional_id, amount_cents, date, note, closing_id null).
- `bookings.commission_closing_id uuid null`: a reserva entra em **um** fechamento só (impede pagar duas vezes). FKs compostas, RLS, `unique(tenant_id, id)`.
- Fluxo: Financeiro → Comissões → escolhe o período → vê por profissional (atendimentos, base, comissão, vales, **a pagar**) → "Fechar e marcar como pago". Histórico de fechamentos com detalhe.
- Fora da v1 (deixar anotado): descontar a taxa do cartão da base (o MinhaAgenda lançou isso em 2026), pagamento parcial, comissão para recepção.

### 5.4 Configuração por profissional
Tela Equipe: quando o módulo está ligado, campo "Comissão (%)" no profissional e lista de exceções por serviço. Desligado, nada aparece.

### 5.5 Permissões
Proprietário: tudo. Recepção: sem acesso a valores de comissão. Profissional: **decisão pendente** (ver §8), padrão proposto: não vê.

### Testes
Unidade: cálculo (rateio de desconto, exceção por serviço, arredondamento, % zero/nulo). Pg: isolamento entre salões, `commission_closing_id` impede fechamento duplo, desfazer bloqueado em reserva fechada, soma do fechamento bate com as reservas.

### Estado da 7B (implementada)

Feito: migração `0042`; `finance_settings` com dois interruptores (`payments_enabled`, `commissions_enabled`; ligar comissões liga o pedido de valor); `bookings` com valor cobrado, forma de pagamento, data do atendimento, comissão e fechamento; folha do "Atendido" (agenda e revisão pendente) só com módulo ligado; receita do Painel e dos Clientes usa `coalesce(valor cobrado, total)`; cálculo da comissão por serviço com rateio de desconto e arredondamento único; exceção por serviço guardada em `professional_services.commission_percent` (preservada quando a Equipe regrava os vínculos); tela Financeiro → Comissões (a pagar no mês, vales, porcentagens, histórico); fechamento de uma reserva em um único fechamento; desfazer "Atendido" bloqueado depois do fechamento; exportação de dados com os campos novos.

Decisões de implementação que diferem do texto acima:
- A porcentagem fica em Financeiro → Comissões (e não dentro do cadastro do profissional), para não mexer num formulário já complexo.
- Vales maiores que a comissão do período **bloqueiam** o fechamento (sem saldo negativo na v1).
- Atendidos sem comissão calculada **bloqueiam** o fechamento até "Calcular atendimentos".
- Só o proprietário vê e mexe em comissões (recepção e profissional, não).

Ficou para depois: profissional ver a própria comissão (opção ligável); mostrar "já pago online" (sinal) na folha do "Atendido"; relatório por forma de pagamento (entra no resumo da 7C).

## 6. Etapa 7C — Despesas e Resumo financeiro

### Despesas
- Tabela `expenses`: id, tenant_id, description, category (lista fixa: Aluguel, Contas (água/luz/internet), Materiais e produtos, Marketing, Taxas e impostos, Salários/retiradas, Outros), amount_cents (> 0), expense_date, note, created_by. RLS e FK como as demais.
- Tela Financeiro → Despesas: lista por mês (reusa `MonthSwitcher`), adicionar/editar/apagar, total por categoria. Sem anexos (evita disco/backup, preocupação já registrada).
- **Recorrência mensal** ("repetir todo mês"): fica como melhoria da própria etapa se couber; se entrar, tabela `expense_recurrences` e criação **preguiçosa** ao abrir o mês, idempotente.

### Resumo financeiro (mensal, depois comparável com o mês anterior)
- **Receita realizada** (atendidos no mês, valor cobrado) − **Comissões do mês** (snapshot das reservas atendidas no mês) − **Despesas do mês** = **Resultado**.
- Quebras simples: receita por forma de pagamento (com "não informado"), despesas por categoria, receita por profissional (já existe no Painel; reaproveitar o componente).
- Rótulos honestos: "Resultado" é do que foi lançado; atendimento sem forma de pagamento aparece como "não informado"; previsão dos próximos 30 dias continua só no Painel e nunca entra no resultado.
- Sem metas, sem fluxo de caixa, sem DRE nesta versão.

### Testes
Unidade: fechamento de mês, mês sem dados, mês com só despesas. Pg: RLS de `expenses`; soma do resumo confere com as linhas.

### Estado da 7C (implementada)

Feito: migração `0043` (`expenses` com RLS e `finance_settings.expenses_enabled`); terceiro interruptor "Controlar despesas e ver o resumo financeiro"; Financeiro virou três abas (Resumo em `/painel/financeiro`, Despesas em `/painel/financeiro/despesas`, Comissões em `/painel/financeiro/comissoes`), cada uma só aparece com o módulo ligado; despesas por mês com adicionar/editar/apagar e total por categoria (só proprietário); resumo do mês com Receita − Comissões − Despesas = Resultado, comparação com o mês anterior, receita por forma de pagamento (com "Não informado") e despesas por categoria; mês calculado no fuso do salão; exportação de dados versão 5 com as despesas.

Ficou para depois: recorrência mensal de despesas; receita por profissional no resumo (já existe no Painel).

## 7. Itens transversais

- **LGPD:** incluir as tabelas novas na exportação de dados do salão (`export-data-button`), na exclusão de conta (cascata) e, onde houver, no `audit_log` (fechamento de comissão, apagar despesa). Aniversário é dado pessoal: constar na política de privacidade.
- **Planos:** o schema de `plans` só tem profissionais e mensagens. Proposta: lançar para todos, medir uso e só depois decidir se Comissões/Despesas viram diferencial dos planos Profissional e Studio (exigiria coluna de recursos no plano).
- **Demo** (`src/app/demo`): opcionalmente incluir dados fictícios de aniversariantes e financeiro.
- **Landing:** só atualizar a página de vendas depois de cada etapa estar no ar e testada.
- **Antes de codar:** o `AGENTS.md` avisa que este Next.js tem mudanças incompatíveis; ler `node_modules/next/dist/docs/` (rodar `pnpm install` antes, `node_modules` não está presente neste ambiente) e seguir o padrão de `src/app/painel/configuracoes/sinal` para tela de configuração e `src/server/dashboard` para consultas.
- **Migrações:** `0041` em diante, com o bloco de RLS copiado de `0040` (ENABLE + FORCE + política `tenant_isolation`). Rodar `pnpm test`, `pnpm test:pg`, `pnpm typecheck` e `pnpm lint` a cada etapa.
- **Riscos:** (1) dinheiro: qualquer erro de arredondamento ou dupla contagem destrói a confiança, daí os testes de soma; (2) tela do dono poluída (preocupação de Ricardo): por isso tudo nasce desligado e o menu só mostra o que foi ativado; (3) desfazer atendimento depois de pagar comissão.

## 8. Decisões que dependem de Ricardo (com a recomendação)

1. **Aniversário só com dia e mês, sem ano?** Recomendo sim.
2. **Profissional vê a própria comissão (somente leitura)?** Recomendo sim, como opção ligável; padrão desligado.
3. **Comissão calculada sobre o valor cobrado (já com desconto)?** Recomendo sim. Taxa de cartão descontada fica para depois.
4. **Mudou o % só vale daqui para frente** (snapshot), com botão para calcular o mês ao ativar? Recomendo sim.
5. **Folha "Atendido" com valor e forma de pagamento só quando algum módulo financeiro estiver ligado?** Recomendo sim (continua 1 toque para quem não usa).
6. **Desfazer atendido já fechado em comissão:** bloquear. Recomendo bloquear.
7. **Despesas:** categorias fixas na v1 e recorrência mensal só se sobrar tempo? Recomendo sim.
8. **Planos:** liberar para todos agora e decidir o diferencial de preço depois? Recomendo sim.
9. **Mensagem de aniversário:** só abre o WhatsApp com texto pronto (sem envio automático) nesta etapa? Recomendo sim.

## 9. Fora deste plano (futuro, sem prioridade)

Comanda e produtos com estoque, pacotes/sessões, anamnese, cupom de aniversário automático, lista de espera, descontar taxa de cartão na comissão, metas financeiras, exportação do resumo.
