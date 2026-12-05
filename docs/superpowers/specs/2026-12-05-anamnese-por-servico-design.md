# Plano 11: ficha de anamnese por serviço, preenchida pelo cliente no agendamento (desenho)

Data: 05-12-2026. Pedido de Ricardo (dono da plataforma), a partir de um teste em produção: ligou a anamnese, agendou como cliente novo e a ficha não apareceu, porque hoje ela só é preenchida pela equipe no painel (plano 8 deixou o preenchimento pelo cliente de fora).

## Intenção
Salões têm serviços que exigem ficha de saúde (estética) e outros que não (manicure). O dono cria **modelos de ficha com nome**, escolhe **qual modelo cada serviço usa** e se ele é **obrigatório**. No agendamento público, o cliente preenche as perguntas dos serviços que escolheu e as respostas chegam à ficha dele no painel.

## Metas
- Vários modelos por salão, cada um com nome e suas perguntas (os mesmos tipos de campo do plano 8).
- Por serviço: modelo (ou nenhum) e chave "Obrigatória".
- Formulário no passo "Seus dados" do agendamento público; várias fichas num só formulário.
- Respostas chegam à ficha do cliente sem risco de sobrescrever dado de outra pessoa.

## Fora do escopo
Reconhecer cliente que volta (pré-preencher), enviar link por WhatsApp, assinatura de termo, fotos, histórico de versões, textos de consentimento diferentes por modelo.

## Anti-metas
Qualquer caminho em que digitar o telefone de outra pessoa permita ler ou alterar a ficha de saúde dela. Perder agendamento por ficha quando o dono não exigiu.

## Decisões de Ricardo
- Modelos com nome, escolhidos por serviço na edição do serviço (lista dos modelos criados ou "nenhum").
- Chave "Obrigatória" **no serviço**. Ligada: o cliente não consegue agendar sem preencher. Desligada: há um botão **Pular** (a ficha é preenchida no local).
- Vários serviços: as perguntas dos modelos se juntam numa tela só.
- As informações ficam por cliente (alergias etc.).
- Onde houver dúvida, o jeito mais seguro.

## Abordagens
1. **Respostas presas ao agendamento; viram ficha do cliente com regra de segurança (escolhida).** Cliente novo (criado por este agendamento): vai direto para a ficha. Cliente que já existia: fica "pendente", a equipe vê e importa com um clique.
2. Gravar direto na ficha do cliente pelo telefone. Rejeitada: quem digitar o telefone de outro cliente sobrescreve a ficha de saúde dele.
3. Link separado depois do agendamento. Rejeitada: mais atrito e o cliente pediu o fluxo dentro do agendamento.

## Desenho
**Dados (migração aditiva, sem apagar nada):**
- `anamnesis_templates(id, tenant_id, name, fields jsonb, created_at, updated_at)`, nome único por salão, até 10 modelos, RLS como as demais.
- A ficha atual (`anamnesis_settings.fields`) vira o modelo "Ficha padrão" na migração. `anamnesis_settings.enabled` continua sendo o interruptor geral: desligado, o site público não mostra formulário, mas as escolhas dos serviços são mantidas.
- `services.anamnesis_template_id` (opcional, chave estrangeira composta com o salão) e `services.anamnesis_required boolean default false`. Serviços existentes ficam sem modelo.
- `booking_anamnesis(id, tenant_id, booking_id único, customer_id, answers jsonb, skipped bool, consent_at, imported_at, imported_by, created_at)`, apagada com o agendamento e com o cliente.
- Modelo em uso por algum serviço não pode ser excluído (a mensagem lista os serviços).

**Painel do dono:**
- Configurações > Ficha de anamnese: lista de modelos, criar, renomear, editar perguntas, excluir.
- Edição do serviço: seletor de modelo e a chave "Obrigatória" (só aparece com modelo escolhido).

**Agendamento público:**
- O servidor monta o formulário a partir dos **serviços escolhidos** (o cliente nunca manda a lista de perguntas) e junta os modelos. Pergunta igual (mesmo texto, tipo e opções) aparece uma vez.
- Se algum serviço escolhido for obrigatório: sem botão Pular. Se nenhum for: botão **Pular**. Perguntas marcadas como obrigatórias no modelo valem só quando a pessoa não pulou.
- Caixa de consentimento obrigatória ao preencher; a data fica guardada.
- Respostas validadas no servidor (tipos, opções, tamanhos) na mesma transação do agendamento. Com sinal em Pix, as respostas já ficam salvas ao criar o agendamento.
- Nunca mostra resposta de ficha existente. Limite de tentativas do agendamento público vale também aqui.

**Painel da equipe:**
- No agendamento e na ficha do cliente: "Ficha: preenchida", "pulada" ou "pendente de importação" (com botão Importar, que pede confirmação se já existe ficha). Mesmas regras de acesso de hoje: profissional só vê clientes que atendeu; some do modo suporte.
- Preenchimento pela equipe continua, escolhendo o modelo.
- Exportação e exclusão de conta/cliente incluem os dados novos. Política de privacidade ajustada ao preenchimento pelo cliente.

## Decisões minhas (marcadas para conferir)
- Cliente novo vai direto para a ficha; cliente existente fica pendente de importação (segurança).
- O formulário aparece a cada agendamento (sem reconhecer quem volta, para não vazar que o telefone existe).
- Máximo de 10 modelos por salão; 30 perguntas por modelo, como hoje.
- Modelo em uso não pode ser excluído.

## Testes
Unidade (PGlite): junção e deduplicação de perguntas, obrigatório x pular, validação contra o que o servidor monta, cliente novo x existente, importação, interruptor desligado, isolamento entre salões, exportação, exclusão em cascata, migração do modelo atual. Postgres real: RLS. E2E: dono cria dois modelos e liga a dois serviços, cliente agenda dois serviços e vê perguntas juntas, pula quando permitido, trava quando obrigatório, equipe importa. Capturas em celular e computador, claro e escuro.

## Deploy
Só com o OK do Ricardo, depois do backup do banco. A VPS caiu por falta de memória no último build; resolver isso antes de qualquer novo deploy.
