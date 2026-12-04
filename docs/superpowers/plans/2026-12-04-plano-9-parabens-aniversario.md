# Plano 9 — Parabéns de aniversário automático (com desconto opcional)

Data: 04-12-2026. Pedido de Ricardo: uma mensagem automática de WhatsApp no aniversário do cliente, no mesmo molde do lembrete de confirmação: um cartão em Configurações → Mensagens em que o dono liga e desliga e escolhe entre **só o parabéns** ou **parabéns com desconto** (5% ou 10%), válido por **15 dias a contar da data da mensagem**. O desconto só vale **mediante a apresentação de um documento**, para confirmar a data de nascimento.

Este documento é só o plano (decidido por Ricardo em 04-12-2026 como **planejamento**, sem implementar ainda). Nada foi implementado.

## 1. O que o dono vê
- Em Configurações → Mensagens WhatsApp, um sexto cartão **"Parabéns de aniversário"** (interruptor Ativado/Desativado, salva na hora, como os outros cinco). Desligado por padrão.
- **Ao ligar pela primeira vez**, abre a janela **"Mensagem de marketing: cobrada à parte"**. Ela diz, em linguagem simples, que o parabéns com oferta é uma mensagem de marketing da Meta, que **não está incluída na mensalidade nem na franquia**, quanto custa cada envio (valor em reais, definido por Ricardo) e como é cobrado, que só recebe quem autorizou, e que o desconto é do próprio salão. O dono marca **"Li e aceito"** e só então o cartão liga (ver 3.2).
- Ligado, o cartão abre a escolha do desconto, também salva na hora: **Só parabéns** ou **Parabéns com desconto**, e neste caso o **dono escolhe o percentual**: atalhos de 5%, 10%, 15% e 20% e um campo **"Outro"** (número inteiro de 1 a 50). Embaixo, a prévia do texto que o cliente recebe, já com o percentual e a validade.
- O cartão mostra o **preço por mensagem** e o **gasto do mês** ("12 parabéns enviados · R$ X").
- Uma linha de contexto: "X de Y clientes com aniversário cadastrado autorizaram receber" (ver decisão 1).
- Na ficha do cliente e na tela Aniversariantes, quem recebeu ganha uma etiqueta: "Parabéns enviado em 10/12 · 10% até 25/12 (conferir documento)". É o que a recepção olha na hora de cobrar.

## 2. O que o cliente recebe
Um envio por cliente por ano, **às 9h no fuso do estabelecimento**, no dia do aniversário (quem nasceu em 29/02 recebe em 28/02 nos anos não bissextos, regra que o app já usa).

- **Só parabéns** (modelo `birthday_greeting`): "Olá, {{1}}! Todo o time do {{2}} deseja um feliz aniversário! Que o seu dia seja muito especial."
- **Com desconto** (modelo `birthday_discount`): "Olá, {{1}}! Feliz aniversário! O {{2}} preparou um presente: {{3}}% de desconto nos atendimentos até {{4}}. Para usar, apresente um documento com a sua data de nascimento no atendimento."
- Os dois levam o botão **"Não quero receber"** (descadastro).
- **Validade:** data do envio + 15 dias, contada no fuso do estabelecimento e inclusive (enviado em 10/12, vale até 25/12). A data sai escrita na própria mensagem.
- Quem recebe o desconto vê o percentual que **o dono escolheu** (qualquer valor de 1 a 50, não só 5% e 10%).
- **O desconto não é automático.** A recepção confere o documento e digita o valor cobrado no "Atendido" (7B). O app só mostra o aviso e a validade.

## 3. Decisões que preciso de você
Cada uma tem a minha recomendação; o plano segue por ela se você não disser o contrário.

1. **Quem recebe: só quem autorizou (recomendado) ou todos com aniversário cadastrado?** Hoje a política e os termos dizem que as mensagens são só de agendamento e que o salão nunca usa isso para propaganda; nenhum cliente consentiu com ofertas. A Meta também exige autorização prévia para mensagens de marketing, e a LGPD pede consentimento claro. Recomendo **autorização explícita** (detalhes na seção 5). O custo é o alcance: no começo ninguém terá autorizado; o número cresce conforme o dono marca na ficha e o cliente marca no formulário público.
2. **Custo (decidido por Ricardo em 04-12-2026).** O parabéns, e principalmente o com desconto, é mensagem de **marketing** na Meta: R$ 0,3217 por mensagem entregue no Brasil, contra R$ 0,035 das de utilidade (cerca de 9 vezes mais; valores de outubro de 2026 vindos de pesquisa na web, a confirmar na tabela oficial da Meta antes de lançar; podem ter impostos). Um salão com 40 aniversariantes autorizados no mês custa cerca de R$ 12,87 de Meta, contra R$ 39,90 do plano Essencial. **Decisão: só nos planos Profissional e Studio** (mesmo precedente do lembrete de 2 h; no Essencial o cartão aparece travado, com o aviso do plano). **Atualização (Ricardo, 04-12-2026):** o custo é **cobrado à parte do estabelecimento**, com aceite de termo na ativação (ver 3.1 e 3.2). Por ser cobrado à parte, o parabéns **não consome a franquia mensal do plano** (a franquia é das mensagens de utilidade); ele continua contando no limite diário de 250 da Meta. O painel `/admin/whatsapp` passa a mostrar o custo de marketing **separado**, com a tarifa certa (hoje o cálculo usa R$ 0,035 para tudo).
3. **Percentuais (decidido por Ricardo em 04-12-2026).** O dono escolhe o percentual na ativação do cartão: atalhos de 5%, 10%, 15% e 20% e um campo livre. **Recomendo teto de 50%** e só números inteiros, para evitar um erro de digitação (por exemplo 100) virar promessa ao cliente. O modelo da Meta é um só, com o percentual como variável. O percentual fica congelado em cada envio já enfileirado.
4. **Atraso.** Se o servidor ficar fora do ar no aniversário, o parabéns ainda sai no **dia seguinte**; depois disso é descartado (parabéns atrasado em dias é estranho, e o desconto valeria 15 dias a partir de um envio tardio).
5. **Quem liga a função num salão que já tem clientes:** nunca retroativo. Só recebem os aniversários que caem **a partir do dia em que o dono ligou**.

### 3.1 Cobrança à parte (decidido): saldo pré-pago de marketing
Ricardo decidiu (04-12-2026) que o custo é do estabelecimento, porque o parabéns é um serviço **não essencial, de marketing**, avisado na ativação e **aceito em termo**, e que a cobrança é por **saldo pré-pago**. O **preço por mensagem fica para definir depois** (custo da Meta, R$ 0,3217 por mensagem entregue a confirmar na tabela oficial, mais a margem que Ricardo escolher); até lá o plano e o código tratam o preço como um valor configurável, nunca fixo no texto.

Como funciona o pré-pago:
- O dono compra créditos por **Pix** (o app já sabe gerar e conciliar Pix do plano) e cada parabéns **entregue** consome o saldo. **Sem saldo, o parabéns não sai** e o cartão avisa ("Saldo insuficiente: recarregue para continuar"). Não existe fatura de surpresa nem risco de a Eneven pagar a Meta e não receber.
- O cartão mostra **saldo**, **preço por mensagem** e **gasto do mês**; aviso de saldo baixo quando der para poucos envios.
- **Reserva e consumo:** ao enfileirar, o app confere se o saldo cobre os envios do dia; no worker o crédito é **reservado antes do envio** (mesmo cuidado da franquia hoje) e **confirmado só quando a Meta entrega**; se a Meta recusa ou o envio não é entregue, a reserva volta ao saldo (**recomendação, ainda sem resposta de Ricardo: devolver o crédito de mensagem recusada ou não entregue**).
- **Aberto, sem pressa:** o preço por mensagem; se os créditos têm validade (recomendo que não); valor mínimo e pacotes de recarga (por exemplo R$ 20, 50 e 100); reembolso do saldo não usado quando a conta é cancelada (a decidir com o jurídico).
- **Detalhe técnico:** `billing_charges` é do **plano** (cada linha compra um mês de acesso, com `plan_id` e período), então os créditos têm tabelas próprias com RLS: saldo por estabelecimento, lançamentos (recarga, reserva, consumo, estorno) e recargas por Pix, reaproveitando o jeito de gerar e conciliar o Pix do plano. É a **PR 9B** (ver seção 9).

### 3.2 Termo de marketing na ativação
- Texto curto e próprio: o que é a mensagem de marketing, que é **cobrada à parte** a R$ X por mensagem (valor vigente), que é por saldo pré-pago, que só envia a clientes que autorizaram, que o estabelecimento é o controlador dos dados e responsável pelo desconto que oferece, e que pode desligar a qualquer momento.
- Fica registrado: **quem aceitou** (usuário proprietário), **quando**, a **versão do termo** e o **preço por mensagem** que valia. Mudou o texto ou o preço: o cartão pede **novo aceite** antes de seguir enviando; enquanto isso, o parabéns **não sai**.
- Só o **proprietário** liga e aceita. Em modo suporte não liga.
- O servidor **recusa ligar sem aceite**, mesmo se alguém chamar a ação direto.

## 4. Como funciona por dentro
Reaproveita o que já existe e é testado: fila `whatsapp_queue`, reserva de franquia antes do envio, "incerto exige revisão" em `/admin/whatsapp`, relógio de 5 min, `whatsapp_messages`, webhook.

- **Fila.** Hoje cada item da fila é de um agendamento (`booking_id` obrigatório, com chave composta para `bookings`). Para o parabéns: `booking_id` passa a aceitar nulo, entra `customer_id` (chave composta para `customers`, cascata) e uma restrição garante "ou agendamento, ou cliente". A chave de não duplicar (`tenant, booking, template, event_key`) não vale para nulo, então entra uma segunda, parcial: **`(tenant_id, customer_id, template_type, event_key)` onde `booking_id` é nulo**, com `event_key = "2026"` (o ano). Um parabéns por cliente por ano, mesmo se o ciclo rodar duas vezes ou o dono trocar de "só parabéns" para "com desconto" no mesmo dia.
- **Enumeração `whatsapp_template_type`** ganha `birthday_greeting` e `birthday_discount`.
- **Agendador** novo (`server/whatsapp/birthday-scheduler.ts`), chamado em `runWhatsAppCycle` junto com os lembretes: para cada estabelecimento com a função ligada, no fuso dele, às 9h ou depois (até o fim do dia seguinte), acha clientes com aniversário hoje (`birthdayOffset`, já existente), autorizados, sem descadastro, sem envio no ano, e enfileira. Congela na fila o **percentual e a validade** daquele envio (colunas `discount_percent` e `valid_until` no item), para mudar a configuração depois não alterar mensagens já agendadas.
- **Worker** (`queue.ts`, `reserveNext`): ramo para itens sem agendamento. Reutiliza a conferência de estabelecimento ativo, plano (Profissional ou Studio), limite diário de 250 da Meta, aceite vigente do termo e, quando a cobrança estiver pronta (PR 9B), saldo; **não consome a franquia mensal** (a contagem da franquia passa a ignorar os tipos de parabéns); antes do envio **reconfere** que a função continua ligada, que o cliente ainda está autorizado e que ninguém descadastrou. É o trecho mais sensível do app de mensagens, então a mudança é pequena e coberta por testes antes de qualquer outra coisa.
- **Modelos** em `templates.ts` (`buildTemplatePayload`), com o botão de descadastro (payload `OPTOUT:<id do item>:<token>`).
- **Descadastro.** `interactive-actions.ts` trata `OPTOUT`: confere o token e o telefone remetente (mesma regra de hoje), marca o cliente como "não quer receber" e responde com um texto de confirmação. Vale para todas as mensagens de marketing desse estabelecimento, e o dono vê o estado na ficha.
- **Histórico.** `whatsapp_messages` já guarda o envio; a etiqueta da ficha lê o item da fila/mensagem (percentual e validade), sem tabela nova.

### 4.1 Dados da configuração
Colunas novas em `tenant_notification_settings`: `birthday_enabled` (padrão falso), `birthday_discount_percent` (nulo = só parabéns; 1 a 50), `birthday_terms_version`, `birthday_terms_accepted_at`, `birthday_terms_accepted_by` (usuário), `birthday_terms_price_cents` (preço por mensagem aceito). O cartão só vale se o aceite corresponde à versão vigente do termo.

## 5. Autorização (opt-in) — dados
Em `customers`: `birthday_opt_in_at timestamptz` (quando autorizou, nulo = não autorizou) e `marketing_opt_out_at timestamptz` (descadastro; vence a autorização).

- **Formulário público:** ao lado do campo de aniversário (7A), uma caixa **desmarcada** "Quero receber um parabéns, e ofertas, do {estabelecimento} no meu aniversário pelo WhatsApp". Só aparece se o estabelecimento ligou a função.
- **Painel:** em "Editar dados" do cliente, caixa "Autorizou receber o parabéns de aniversário (combinado com o cliente)". A tela Aniversariantes ganha o filtro "Autorizados".
- **Clientes que já existem:** ninguém autorizado. O dono pode marcar ao atender; a tela mostra quantos faltam.
- **Textos legais:** os **Termos** (item que diz que o envio é só transacional e nunca propaganda) e a **Política de Privacidade** (finalidades) passam a citar o parabéns, com oferta, **somente a quem autorizou**, com base no consentimento e como revogar (botão da mensagem ou falar com o estabelecimento). O controlador é o estabelecimento; a Eneven é operadora.
- **Exportação e exclusão de conta:** as duas colunas novas entram na exportação (versão 7) e somem com o cliente.

## 6. Modelos na Meta (fora do código)
- Criar `birthday_greeting` e `birthday_discount` em **pt_BR**, categoria **Marketing**, com botão de resposta rápida "Não quero receber". Aprovação normalmente leva de minutos a um dia. **O cartão só pode ser ligado em produção depois que os dois estiverem Ativos**; a tela avisa se o modelo não existe (como já acontece com os outros).
- A Meta pode reclassificar o "só parabéns" como marketing mesmo que eu envie como utilidade; por isso os dois são criados já como marketing.
- Mesmo número e mesma conta de hoje ("Agenda Eneven"). A Meta ainda limita quantas mensagens de marketing cada pessoa recebe de todas as empresas por dia; quando ela recusa, o envio fica marcado como falho e o motivo aparece em `/admin/whatsapp`.

## 7. Telas e arquivos
- `src/db/schema.ts`, migração `0045` (`drizzle-kit generate --name parabens`, mais RLS onde houver tabela nova; aqui são só colunas e uma restrição, as tabelas existentes já têm RLS).
- `src/server/whatsapp/`: `types.ts`, `templates.ts`, `queue.ts`, `birthday-scheduler.ts` (novo), `cycle.ts`, `interactive-actions.ts`.
- `src/server/clients/`: `mutations.ts`, `queries.ts` (opt-in, etiqueta, contagem de autorizados).
- Configurações: `app/painel/configuracoes/mensagens/{page,actions}.ts(x)` e `components/settings/whatsapp-settings-form.tsx` (cartão com a escolha embutida).
- Cliente: `client-form-dialog.tsx`, `client-profile.tsx`, `clientes/aniversariantes/page.tsx` (etiqueta e filtro; o botão manual "Parabéns" continua existindo para quem não autorizou: a mensagem sai do WhatsApp do próprio dono, e ele decide).
- Página pública: `booking-flow.tsx` e `server/public/{schemas,booking}.ts` (caixa de autorização).
- Admin: `server/platform/whatsapp-metrics.ts` (custo separado marketing x utilidade).
- Legal: `src/content/legal.ts`. Exportação e exclusão de conta: `server/export/agenda.ts`, `server/account/delete-account.ts`.
- `README.md` (seção de mensagens) e esta pasta de planos.

## 8. Testes
- **Unidade (PGlite):** quem entra (aniversário hoje, 29/02, autorizado, sem descadastro, função ligada); um envio por ano mesmo com dois ciclos; não retroativo; janela de atraso (hoje e dia seguinte, depois descarta); 9h no fuso do estabelecimento; validade de 15 dias inclusive e virada de mês/ano; percentual e validade congelados no enfileiramento; troca de "só parabéns" para "com desconto" entre dois ciclos; plano Essencial bloqueado (decidido: só Profissional e Studio), tanto ao ligar o cartão quanto no worker; franquia e limite diário; revalidação no worker (função desligada ou descadastro depois de enfileirar); `OPTOUT` com token inválido e com telefone diferente; isolamento entre salões.
- **Percentual e termo:** percentual de 1 a 50 inteiro (0, 51, 5,5 e texto são recusados); sem aceite o servidor recusa ligar; aceite grava usuário, data, versão e preço; versão ou preço novo exige novo aceite e, até lá, nada sai; recepção, profissional e modo suporte não ligam; o parabéns **não conta na franquia** do plano mas conta no limite diário da Meta.
- **Modelos:** `buildTemplatePayload` dos dois, com os parâmetros na ordem certa e o botão.
- **Postgres real (`test:pg`):** a restrição "ou agendamento, ou cliente", a chave parcial de não duplicar e a RLS.
- **Exportação e exclusão de conta:** colunas novas.
- **e2e:** dono liga o cartão e escolhe 10%; cliente marca a autorização no formulário público; ciclo roda com o cliente "fake" da Meta e a etiqueta aparece na ficha; descadastro; cartão desligado não envia.
- **Capturas** em celular, computador e modo escuro do cartão, da ficha e da página pública.
- **Teste real antes de liberar:** um cliente de teste com o número de Ricardo, aniversário no dia, nos dois modos (só parabéns e com desconto), depois conferir a mensagem, a validade escrita, o botão de descadastro e o custo em `/admin/whatsapp`.

## 9. Etapas (duas PRs, na ordem)
**PR 9A: o parabéns**
1. Migração, tipos, modelos e botão (puro, sem envio ainda).
2. Opt-in e descadastro (formulário público, ficha, webhook): nada sai ainda, mas já se junta autorização.
3. Agendador e worker com a fila generalizada (a parte de risco).
4. Cartão em Mensagens com a escolha do percentual, o termo de aceite, as etiquetas, o admin com custo separado e os textos legais.
5. Testes, capturas, leitura do fluxo, README.

**PR 9B: a cobrança à parte** (saldo pré-pago ou o mecanismo decidido em 3.1): tabelas de saldo e lançamentos, compra de créditos por Pix, consumo a cada envio entregue, devolução em falha, tela de saldo no cartão, aviso de saldo baixo, testes de dinheiro (idempotência, conciliação, saldo nunca negativo).

**Liberação:** a 9A pode ser mesclada, mas o recurso **fica fechado para os estabelecimentos** (só o salão de teste de Ricardo) **até a 9B estar no ar**, porque cobrar à parte sem poder cobrar seria pagar a Meta do próprio bolso. Os modelos da Meta são criados e o teste real feito depois do merge da 9A.

## 10. Riscos
- **Mexer na fila de envio**: é o código que já protege franquia e envio incerto. Mitigação: ramo isolado, suíte atual intacta e nova por cima.
- **Custo de marketing** corroer a margem do plano: ver decisão 2.
- **Meta recusar ou reclassificar o modelo**: mitigação, texto simples e sem promessa exagerada; o cartão só liga com o modelo ativo.
- **Mensagem de marketing sem consentimento** (multa da LGPD, número bloqueado pela Meta): mitigação, opt-in obrigatório e descadastro em um toque.

## 11. Fica de fora (futuro)
Aplicar o desconto automaticamente no "Atendido"; código ou QR de cupom; desconto diferente por serviço; texto da mensagem editável pelo dono (precisa nova aprovação na Meta a cada mudança); outras datas (cliente que não volta, pós-atendimento); relatório de quantos usaram o desconto.
