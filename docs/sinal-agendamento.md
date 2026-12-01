# Sinal no agendamento

> Situação: **PR 1 e PR 2 prontas** na branch (conta do Mercado Pago do dono, configuração e o cliente pagando
> Pix ou cartão na página pública). Tudo desligado até as variáveis abaixo. Falta: teste real com dinheiro e
> a regra de devolução (decisão do Ricardo).

## O que a PR 1 entregou (conta e configuração)

- **Configurações > Atendimento > Sinal do agendamento** (`/painel/configuracoes/sinal`), só para o proprietário
  e bloqueada no modo suporte. Com o recurso desligado aparece "Em breve".
- **Conectar Mercado Pago** (`/api/sinal/mercado-pago/conectar` → `/retorno`): OAuth com `state` e PKCE S256 em
  cookies de 10 min; confere que o perfil (`/users/me`) é da mesma conta que autorizou. "Trocar de conta",
  "Reconectar" e "Desconectar".
- **Tokens cifrados** (AES-256-GCM, chave derivada do `SESSION_SECRET` com rótulo próprio), tabela
  `deposit_accounts` fora do alcance do papel restrito. Renovação 5 min antes de vencer; falha passageira não
  derruba a conta, só credencial recusada vira "precisa reconectar".
- **Regra do sinal** (`deposit_settings`, com RLS): desligado por padrão; fixo (R$ 1,00 a R$ 10.000,00) ou
  percentual (1% a 100%); ligar exige conta ativa; trocar para outra conta ou desconectar desliga o sinal.
- `depositCentsFor`: percentual arredonda para cima, nunca passa do total, abaixo de R$ 1,00 não cobra.

## O que a PR 2 entregou (o cliente paga)

- **Status novo `awaiting_deposit`** ("Aguardando sinal") e tabela `booking_deposits` (com RLS), migração
  `0040_sinal_pagamento`. O agendamento pela página pública, com o sinal ligado e a conta ativa, nasce
  aguardando o sinal **na mesma transação** que o sinal pendente; ocupa o horário (a trava de conflito só ignora
  `canceled`) e **não avisa ninguém**. Painel nunca pede sinal. Conta do Mercado Pago caída = agenda segue sem
  sinal (não trava o estabelecimento).
- **Cobrança na conta do dono**: Pix (`/v1/payments`, validade de 31 min, chave de idempotência pelo id do
  sinal) e cartão pelo Checkout Pro (só crédito/débito à vista, sem boleto). Uma forma falhando não impede a
  outra; as duas falhando, a página oferece "Gerar pagamento". Sem e-mail do cliente, o Pix vai com
  `sinal+<id>@eneven.com.br` (o Mercado Pago exige e-mail do pagador).
- **Página de pagamento** (`/agendamento/{token}` enquanto aguarda): contagem regressiva, Pix copia e cola + QR,
  botão do cartão, resumo com valor, sinal e o que fica para pagar no local, e "Desistir deste horário". Confere
  a cada 4 s e recarrega sozinha quando confirma ou expira.
- **Confirmação só com o pagamento conferido na API**: aprovado, BRL, valor exato, referência do sinal e a conta
  que recebe. Vira **Agendado** e só então saem o push e o WhatsApp de "agendamento criado" (se o dono ligou
  esse aviso) e o evento no Google Agenda. Idempotente.
- **Três caminhos de conferência**: aviso do Mercado Pago (`/api/webhooks/mercado-pago-sinal`, assinatura
  `x-signature` conferida antes de tudo, 503 para reenviar quando não dá para consultar); a própria página (no
  máximo 1 consulta a cada 10 s); e a rotina de expiração a cada minuto.
- **Expiração**: prazo vencido, confere antes; não pago, libera o horário (cancelado sem aviso ao cliente) e
  cancela o Pix no Mercado Pago. Sem conseguir conferir, adia até 1 h depois do prazo.
- **Pagamento atrasado**: horário ainda livre e no futuro, reativa; ocupado, ou agendamento cancelado por alguém,
  registra `paid_after_cancel` (o dono devolve pelo Mercado Pago).
- **Desistência** (cliente) ou cancelamento pela equipe de um agendamento aguardando: sem prazo de cancelamento,
  sem aviso de cancelamento, e o Pix é cancelado no Mercado Pago.
- Painel: selo "Aguardando sinal" (amarelo, borda tracejada), só a ação de cancelar e a explicação do prazo.
- Política de privacidade cita o Mercado Pago da conta do estabelecimento.
- Testes em `tests/deposit/` (conta, regra, cobrança, confirmação, expiração, pagamento atrasado, página).

## Como ligar (Ricardo)

**Já feito no Easypanel (01-12-2026, serviço `eneven/agenda-web`):** as quatro variáveis foram criadas. As três do
Mercado Pago reaproveitam o **mesmo aplicativo OAuth do Eneven Delivery** (valores copiados do `delivery-api`:
`MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`), e `DEPOSIT_ENABLED` ficou `false`:

```
MERCADO_PAGO_OAUTH_CLIENT_ID=...            (mesmo do Delivery)
MERCADO_PAGO_OAUTH_CLIENT_SECRET=...        (mesmo do Delivery)
MERCADO_PAGO_DEPOSIT_WEBHOOK_SECRET=...     (mesmo do Delivery)
DEPOSIT_ENABLED=false                       (troque para true quando o teste real passar)
```

As variáveis só valem para o container depois de reiniciar/deploy. **Falta, do seu lado:**

1. No aplicativo do Mercado Pago (o mesmo do Delivery), em **Redirect URLs**, **acrescentar**
   `https://agenda.eneven.com.br/api/sinal/mercado-pago/retorno` (sem tirar a do Delivery, que é
   `https://api.pedir.eneven.com.br/loja/pagamentos/mercadopago/retorno`). Se o painel só aceitar uma URL,
   crie um aplicativo novo para a Agenda e troque as três variáveis.
2. Conferir que o **PKCE** está ativo nesse aplicativo (o Delivery já usa; a Agenda sempre manda S256).
3. Conferir em **Webhooks** do aplicativo que a assinatura secreta é a mesma que está em
   `MERCADO_PAGO_DEPOSIT_WEBHOOK_SECRET`. Os avisos da Agenda vão para
   `https://agenda.eneven.com.br/api/webhooks/mercado-pago-sinal` (a URL vai em cada cobrança).
4. **Teste real antes de anunciar**: com `DEPOSIT_ENABLED=true`, conectar uma conta, ligar o sinal com R$ 1,00,
   agendar pelo link e pagar com Pix e com cartão; desistir de um; deixar um vencer. Confirmar no teste real: a
   assinatura do aviso com pagamentos de contas conectadas, o e-mail do pagador no Pix e o cancelamento do Pix.

Atenção ao reaproveitar o aplicativo: na tela de autorização do Mercado Pago o dono vê o **nome do aplicativo**
(o do Delivery). Se isso confundir os donos da Agenda, crie um aplicativo próprio, com o nome da Agenda.
Segredos só nas variáveis do servidor, nunca no chat ou no repositório.

## Ainda falta

- **Regra de devolução** (decisão do Ricardo; veja abaixo). Hoje o dono devolve pelo painel do Mercado Pago.
- Aviso ao dono quando um sinal é pago em agendamento cancelado (hoje só fica registrado e no log).
- Desconectar a conta com sinais pendentes: os pendentes expiram normalmente; a conferência falha e o horário
  é liberado após o prazo.

O dono do estabelecimento pode exigir que o cliente pague um **sinal** (Pix ou cartão) para que o agendamento
feito pela página pública seja confirmado. O dinheiro cai **direto na conta Mercado Pago do dono**; a Eneven não
recebe nem repassa.

## Princípios

- **Desligado por padrão**, em dois níveis: variável geral no servidor (`DEPOSIT_ENABLED=true`, como o
  `GOOGLE_CALENDAR_ENABLED`) e interruptor por estabelecimento. Com o modo desligado, `createBooking` segue
  exatamente o caminho de hoje.
- **Conta do dono via OAuth do Mercado Pago** (mesmo desenho do Pix automático do Eneven Delivery): o dono clica
  em "Conectar Mercado Pago", a Agenda guarda os tokens **cifrados** e cria as cobranças em nome dele. Pode
  desconectar quando quiser.
- **O aviso não é prova**: o webhook só dispara uma **consulta** ao pagamento na API do Mercado Pago; confere
  `approved`, moeda, **valor** e referência (id do agendamento). O corpo do aviso nunca é confiado.
- **Valor sempre do servidor** (calculado a partir do total do agendamento), nunca vindo do navegador.
- **Ninguém marca sinal como pago na mão**: nem botão no painel, nem rota da API.

## Fluxo

1. **Configurações > Sinal do agendamento** (dono): conectar Mercado Pago; ligar "Exigir sinal"; valor (fixo
   ou % do total); prazo para pagar; formas aceitas (Pix e/ou cartão); texto da política de devolução.
2. **Cliente agenda na página pública**: o agendamento nasce com status `awaiting_deposit`. Ele **ocupa o
   horário** (a trava `bookings_no_overlap` só ignora `canceled`), então dois clientes não pagam pelo mesmo horário.
3. **Tela de pagamento**:
   - **Pix**: QR + copia e cola na própria página, com contagem regressiva; a página confere a cada poucos
     segundos e vira "Agendamento confirmado" sozinha.
   - **Cartão**: Checkout Pro do Mercado Pago (página deles). A Agenda nunca toca em dado de cartão.
4. **Pagamento confirmado** (webhook conferido na API): o agendamento passa para `scheduled` (ou `confirmed`,
   decisão pendente) e **só então** saem as notificações que já existem: WhatsApp `booking_created`, push do
   painel e evento no Google Agenda.
5. **Prazo vencido sem pagamento**: rotina a cada minuto **confere o pagamento antes** de cancelar (se pagou e o
   aviso se perdeu, confirma). Sem conseguir conferir, adia (até 1 h). Cancelado = horário liberado e cobrança
   cancelada no Mercado Pago.
6. **Pagamento depois de expirar**: se o horário ainda estiver livre, reativa o agendamento; se não, registra
   "pago em agendamento cancelado" e avisa o dono no painel para devolver.

## Onde o status novo encosta no código atual

O tipo `BookingStatus` é usado em `Record<BookingStatus, ...>`, então o TypeScript aponta todos os lugares.
Pontos já identificados:

| Lugar | Hoje | O que muda |
|---|---|---|
| `bookings_no_overlap` (`drizzle/0003_rls.sql`) | ignora só `canceled` | nada: `awaiting_deposit` já segura o horário |
| `createBooking` (`src/server/agenda/bookings.ts`) | enfileira push e WhatsApp `booking_created` na criação | com sinal: nasce `awaiting_deposit` e **não** notifica; a notificação vai para a confirmação do pagamento |
| `TRANSITIONS` (mesmo arquivo) | 5 status | `awaiting_deposit -> scheduled/confirmed/canceled` |
| Lembretes WhatsApp (`src/server/whatsapp/scheduler.ts`) | só `scheduled`/`confirmed` | nada: já ignora o pendente |
| Google Agenda (`src/server/calendar/sync.ts`) | envia tudo que não é `canceled` | filtrar também `awaiting_deposit` |
| Painel (agenda, detalhe, filtros) | 5 status | selo "Aguardando sinal" e ações limitadas (cancelar) |
| Link de gestão do cliente | remarcar/cancelar | enquanto pendente: só "pagar" ou "cancelar" |

Agendamento criado pelo **painel** não exige sinal (opcional no futuro).

## Dados (esboço)

- `ALTER TYPE booking_status ADD VALUE 'awaiting_deposit'`.
- `tenant_payment_accounts`: tenant, provedor (`mercado_pago`), id do usuário MP, tokens cifrados
  (AES-256-GCM), validade, situação (`active`/`needs_reconnect`). Fora do alcance do papel restrito, como as
  tabelas do Google Agenda.
- `deposit_settings` (ou colunas no tenant): ligado, tipo (fixo/percentual), valor, prazo em minutos, formas,
  texto de devolução.
- `booking_deposits`: agendamento, valor, forma, id da cobrança no MP, status (`pending`, `approved`,
  `expired`, `cancelled`, `refunded`, `paid_after_cancel`), `expires_at`, datas.

## Ordem das PRs

1. **Conexão do Mercado Pago do dono + tela de configuração.** Nada muda no agendamento ainda.
2. **Status `awaiting_deposit` + Pix na página pública + webhook + expiração + notificações após pagamento.**
3. **Painel**: selo, filtro, cancelamento, aviso de "pago em agendamento cancelado".
4. **Cartão** pelo Checkout Pro.

## Limites e riscos

- O dono precisa de conta no Mercado Pago; as taxas do MP saem da conta dele.
- É preciso um **aplicativo OAuth** na conta Mercado Pago da Eneven com a URL de retorno da Agenda (avaliar
  reaproveitar o do Eneven Delivery). Segredos só nas variáveis do servidor.
- Pix no Mercado Pago exige validade mínima de **30 min**: a cobrança nasce com ~31 min e é cancelada quando o
  prazo do agendamento vence.
- **Devolução**: no primeiro corte o dono devolve pelo painel do Mercado Pago; devolução automática pela API
  fica para depois.
- **WhatsApp**: reutilizar o modelo `booking_created` depois do pagamento evita aprovação nova na Meta; um aviso
  "pague seu sinal" exigiria modelo novo.
- **App Android (TWA)**: pagamento de serviço físico não exige o faturamento do Google Play.
- **Stripe** para receber na conta do dono exigiria Stripe Connect (Eneven como plataforma): fica para depois.
- Só o teste real confirma: hora do `x-signature`, e-mail do pagador, cancelamento da cobrança Pix.

## Decisões (Ricardo, 01-12-2026)

1. **Sem comissão da Eneven**: nada de `marketplace_fee`; o sinal inteiro vai para o dono (menos a taxa do MP).
2. **Fixo ou percentual**, o dono escolhe nas configurações.
3. **Após pagar: `scheduled`** (Agendado).
4. **Prazo para pagar: 30 min** (casa com a validade mínima do Pix no MP; a cobrança nasce com ~31 min).
5. **Pix e cartão juntos** na primeira versão do fluxo de pagamento (PRs 2 e 4 podem ir juntas).

## Devolução (em aberto)

O que se sabe do Mercado Pago (conferir no teste real antes de prometer ao dono):
- A devolução pode ser total ou parcial, pela API (com o token do dono) ou pelo painel do MP, até ~180 dias
  depois da aprovação. Pix volta para a conta do pagador; cartão volta na fatura.
- O guia de vendedores do MP diz que **a tarifa não é cobrada em pagamento devolvido**; em devolução parcial a
  regra do Mercado Livre é proporcional. Confirmar no teste real.
- A conta do dono precisa ter **saldo** no MP para a devolução sair.

O estabelecimento já tem em **Regras de agendamento** o prazo "Cliente pode cancelar ou remarcar até"
(`tenants.cancel_window_min`). A regra de devolução pode se apoiar nele: dentro do prazo o próprio cliente
cancela e o sinal volta; fora dele, só falando com o estabelecimento.

Proposta de regra configurável pelo dono:
- **Estabelecimento cancela**: devolve sempre 100%.
- **Cliente cancela com antecedência mínima** (o dono escolhe, ex.: 24 h): devolve 100%.
- **Cliente cancela em cima da hora ou falta**: o sinal fica com o estabelecimento.
- **Remarcação** dentro da regra: o sinal passa para o novo horário.
- No painel, botão "Devolver sinal" que chama a API do MP com o token do dono (sem precisar abrir o MP);
  a tela de agendamento mostra a regra ao cliente antes de pagar.
