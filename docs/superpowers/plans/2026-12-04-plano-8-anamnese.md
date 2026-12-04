# Plano 8 — Ficha de anamnese (opcional por salão)

Data: 04-12-2026. Pedido de Ricardo: nem todo salão vai usar, então é um módulo que o proprietário liga e desliga, escolhendo quais campos a ficha tem. Desligado, o app fica como está.

## 1. Escopo
- **Interruptor** em Configurações → Ficha de anamnese. Desligado por padrão; desligar não apaga fichas já preenchidas (ficam guardadas, só escondidas).
- **Modelo da ficha** editável pelo proprietário: parte de uma sugestão (alergias, medicamentos, gestante/lactante, condições de saúde, cirurgias recentes, observações) e ele remove, renomeia, reordena, torna obrigatório e adiciona campos próprios. Até 30 campos.
- **Tipos de campo:** resposta curta, resposta longa, sim/não (com "Qual?" opcional e opção "destacar quando for Sim"), escolha única e várias escolhas (2 a 12 opções).
- **Ficha por cliente** (uma por cliente), preenchida no painel pela equipe, na ficha do cliente. Mostra quando foi preenchida/atualizada (quem preencheu fica gravado, sem exibir nome); destaques (sim/não marcados como alerta) aparecem como etiquetas no topo.
- Consentimento: na primeira vez, a pessoa que preenche confirma que o cliente informou os dados e autorizou o uso no atendimento; guardamos a data.

Fica de fora (futuro): preenchimento pelo próprio cliente por link, assinatura/termo de consentimento do procedimento, histórico de versões, anexos/fotos, aviso na agenda.

## 2. Decisões
- **Dado sensível (LGPD):** saúde. Só entra quem usa; some do modo suporte; só proprietário configura e apaga; recepção e profissional preenchem/leem, o profissional só dos clientes que já atendeu (mesma regra da ficha do cliente). Incluída na exportação (versão 6) e apagada com a conta e com o cliente (cascata).
- **Respostas guardam o rótulo da época** (foto): mudar o modelo depois não altera fichas antigas; ao editar uma ficha, ela passa a seguir o modelo atual.
- **Validação no servidor** contra o modelo atual: obrigatórios, opções válidas, limites de tamanho; nada de HTML (React escapa).
- Sem módulo ligado, as telas e ações recusam (a ficha não é lida nem escrita).

## 3. Dados
- `anamnesis_settings(tenant_id pk, enabled, fields jsonb, updated_at)`.
- `anamnesis_records(id, tenant_id, customer_id, answers jsonb, consent_at, filled_by_user_id, created_at, updated_at)`, única por cliente, FK composta `(tenant_id, customer_id)` com cascata, RLS como as demais.

## 4. Testes
Unidade (PGlite): validação do modelo, validação das respostas (obrigatório, opção inválida, tamanhos), salvar/atualizar/apagar, escopo do profissional, módulo desligado, isolamento entre salões, modo suporte, exportação, exclusão de conta/cliente. Postgres real: RLS. e2e: configurar, preencher, alertas, desligar. Capturas em celular, computador e modo escuro.
