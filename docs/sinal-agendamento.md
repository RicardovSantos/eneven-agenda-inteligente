# Sinal no agendamento (planejamento)

> Situação: **planejamento**, nada implementado. Este documento guia as próximas PRs.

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

## Decisões pendentes (Ricardo)

1. A Eneven cobra comissão sobre o sinal (`marketplace_fee` do Mercado Pago)?
2. Sinal fixo, percentual ou os dois?
3. Após pagar: `scheduled` ou já `confirmed`?
4. Prazo para pagar (15 ou 30 min)?
5. Primeira versão só Pix, cartão em seguida, ou os dois juntos?
6. Regra de devolução em cancelamento pelo cliente (prazo mínimo de antecedência?).
