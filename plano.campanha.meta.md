# Campanha Meta Ads — Eneven Agenda (teste, atualizado em 29/11/2026)

Conta: Eneven Tech Principal (`1943153123311977`) · Página: Eneven (`1054373304423278`) · Instagram: @eneventech (`17841438342595029`)
Criativo: [campanha-meta/anuncio-agenda-4x5.jpg](campanha-meta/anuncio-agenda-4x5.jpg) (tela real do app e logo oficial)

## O que a conta já ensinou
Campanhas de set/2026: R$ 218,79 gastos. A de "interação WhatsApp" gastou R$ 211,92 para 19 conversas (R$ 11,15 cada) e 28 cliques no link (R$ 7,57 cada), com muita entrega para homens e para 55+. Por isso este teste usa tráfego para a landing, idade limitada e filtro de interesses.

## Configuração

| Item | Valor |
|---|---|
| Campanha | `AGENDA \| trafego LP \| teste Dez26`, objetivo Tráfego |
| Orçamento | R$ 20/dia no conjunto, de 01/12 a 08/12/2026 |
| Otimização | Visualização da página (exige o pixel na landing) |
| Local | Estado de São Paulo |
| Idade e gênero | 22 a 55, todos |
| Interesses (qualquer um) | Salões de beleza, Cosmetologia, Manicure |
| E também | Empreendedorismo ou Pequenas e médias empresas |
| Expansão Advantage de público | Desligada |
| Posicionamentos | Feed do Instagram e do Facebook |
| Público estimado | 5,5 a 6,5 milhões por mês |

O Meta não tem filtro "dono de salão". Os interesses aproximam, e quem filtra de verdade é a arte e o texto.
Massagem, piercing e clínicas de saúde ficam para um segundo conjunto, se o primeiro funcionar.

Segmentação para a API:
```json
{"geo_locations":{"regions":[{"key":"460"}]},"age_min":22,"age_max":55,
 "flexible_spec":[{"interests":[{"id":"6003088846792"},{"id":"6003062618007"},{"id":"6003988602106"}]},
                  {"interests":[{"id":"6003371567474"},{"id":"6003136069408"}]}],
 "publisher_platforms":["facebook","instagram"],
 "facebook_positions":["feed"],"instagram_positions":["stream"],
 "targeting_automation":{"advantage_audience":0}}
```

## Anúncios (mesma arte, três textos)
Botão: Cadastre-se.

**A · Faltas**
Título: `Lembrete no WhatsApp, 1 mês grátis`
Texto:
> Cliente esqueceu o horário e a cadeira ficou vazia? A Eneven Agenda manda o lembrete no WhatsApp na véspera, com botões para confirmar, remarcar ou cancelar. Teste 30 dias grátis, sem cartão.

**B · Tempo**
Título: `Sua cliente agenda sozinha, 24h`
Texto:
> Pare de largar o atendimento para responder "tem horário amanhã?". Sua cliente abre o seu link, escolhe serviço, profissional e horário, e você recebe o aviso no celular. 30 dias grátis, sem cartão.

**C · Segmentos e preço**
Título: `Agenda online a partir de R$ 39,90`
Texto:
> Para salão, manicure, estética, clínica, barbearia e piercing. Agendamento pelo link, lembrete automático no WhatsApp e agenda no celular. 30 dias grátis, sem cartão. Depois, a partir de R$ 39,90/mês.

Link de cada anúncio (trocar `utm_content` por `a`, `b` ou `c`):
```
https://agendamento.eneven.com.br/?utm_source=meta&utm_medium=paid&utm_campaign=agenda_teste_dez26&utm_content=a
```

## Situação em 02/12/2026
- Saldo de R$ 140 por Pix (29/11/2026). Orçamento de R$ 20 por dia no total, definido no conjunto; as três linhas do Gerenciador repetem o valor, mas não se soma. Término em 08/12/2026.
- Anúncios A, B e C **ativados** em 02/12/2026. Primeira decisão só depois de cerca de R$ 60 gastos (3 dias); não mexer em público nem orçamento antes.
- Política de privacidade com o Pixel já está no ar.
- Pendentes: origem do cadastro (UTM) e teste do lembrete no WhatsApp (itens 2 e 3 abaixo). App Meta "Eneven Ads MCP" sem interruptor de modo (casos de uso); ver o README.

## Situação em 29/11/2026
- Campanha `120249862525520135` e conjunto `120249862527200135` criados, pausados.
- Anúncios A, B e C em rascunho no Gerenciador, com os aprimoramentos de IA desligados. Falta publicar.
- O MCP não cria anúncios enquanto o app da Meta dele estiver em modo de desenvolvimento.
- Pixel existente: `Clique do site LP` (`1603553214750928`), em lp.eneven.com.br e agendamento.eneven.com.br.
- Pagamento: recarga por Pix, se a conta permitir fundos pré-pagos.

## Antes de ligar
1. **Pixel.** Instalado na landing em 29/11/2026 (`PageView` e `Lead` no clique de cadastro, com aviso e opção de recusar). A política de privacidade com o Pixel já está publicada (conferido em 02/12/2026).
2. **Origem do cadastro.** Os botões da landing sobrescrevem as UTMs e o app não guarda a origem. Sem corrigir, contar os cadastros novos da semana no painel admin.
3. **Teste do produto.** Fazer um agendamento real e conferir se o lembrete chega no WhatsApp.
4. **Forma de pagamento** da conta de anúncios: https://business.facebook.com/billing_hub

## Quando mexer
| Momento | Sinal | Ação |
|---|---|---|
| Depois de R$ 60 | CTR no link abaixo de 0,7% | Trocar o texto ou a arte |
| Depois de R$ 60 | Um anúncio com custo por clique muito pior | Pausar só ele |
| Fim dos 7 dias | CTR acima de 1% e clique até R$ 1,50 | Manter e passar a otimizar por cadastro |
| 100 cliques ou mais | Nenhum cadastro | O problema é a página ou o cadastro |

As metas são hipóteses de partida. Não mexer no público nem no orçamento nos primeiros 3 dias.

## Ideias para a próxima arte
- Menos texto na imagem: título, um benefício, "30 dias grátis".
- Trocar "evite duplicidade e cancelamentos" por "sem dois clientes no mesmo horário". O sistema impede reserva dupla, mas não impede cancelamento.
- Versão 9:16 para stories e reels.
- Testar uma foto real de profissional no salão.
