# Plano 9 — Nota fiscal (card "Ativar nota fiscal") — RASCUNHO DE PESQUISA

> Estado em 04-12-2026: **só pesquisa, nada construído, sem decisão de construir.** Este documento registra o que foi apurado e as opções, para virar plano de implementação se Ricardo decidir seguir.

## Objetivo
Card "Ativar nota fiscal" em `/painel/integracoes` (ou Configurações). Com a função ativa, depois que o salão recebe o pagamento do cliente aparece o botão "Gerar nota fiscal".

## Restrição de produto (decisão de Ricardo)
- Provedores pagos (Focus NFe, Notaas) não cabem no produto. Tem que ser a via oficial e gratuita.
- Fluxo precisa ser simples para o dono.

## Via oficial (Emissor Nacional / Sefin Nacional)
- API sem cobrança encontrada. `POST /nfse` recebe a DPS assinada e devolve a NFS-e; há consulta, eventos (cancelamento) e parâmetros municipais.
- Exige certificado A1 (mTLS e assinatura XML). O certificado não é gratuito.
- Procuração eletrônica (FAQ 17.7): um e-CPF A1 do integrador pode emitir pelos salões, e a procuração pode ser dada a pessoa física. Sem OAuth: o dono faz um passo manual único na Receita (servicos.receitafederal.gov.br, "Nova Autorização") e o app oferece botão "Verificar". Sem procuração, erro E0718.
- PDF (DANFSe) precisa ser gerado localmente (API de PDF descontinuada em 01-07-2026, NT 008).
- Escopo do v1: MEI e ME/EPP do Simples (obrigados ao Emissor Nacional desde 01-11-2026). Fora: autônomo CPF, salão fora do Simples em município com sistema próprio, salão-parceiro (Lei 13.352/2016).
- Não confirmado: acesso de desenvolvedor comum à produção restrita, limites de uso, regra de 2027 para MEI.

## O que concorrentes e SaaS do segmento fazem
- Quem oferece (Trinks, AppBeleza, Avec, Simples Agenda, Belle, eHair, AgendaPro360 Premium) cobra como adicional (referência R$ 70/mês na Belle; outros sob consulta), usa o A1 ou a senha da prefeitura **do salão**, faz ativação assistida com nota de teste e emite ao fechar a comanda ou pelo histórico.
- MinhaAgenda, Booksy, Fresha, AgendaAí, Meu Agenda App e Minha Agenda Virtual: sem menção a nota fiscal.
- Delivery: responsabilidade é do comerciante (iFood emite só as próprias taxas). Anota AI e Saipos emitem com o A1 do restaurante; cardápios baratos não emitem.
- Conclusão: ausência de nota fiscal não deixa o Agenda atrás dos apps do mesmo porte; a rota gratuita com procuração seria diferencial, mas concentra risco.

## Opções
| Opção | Custo para o salão | Risco | Observação |
|---|---|---|---|
| A. Não emitir; exportar relatório mensal para o contador | zero | nenhum | simples, é o que apps pequenos fazem |
| B. API oficial + procuração ao e-CPF A1 de Ricardo | zero | um certificado assina todos os salões; guardar fora do banco comum; considerar MEI/CNPJ próprio | fluxo mais simples para o dono, passo manual na Receita |
| C. API oficial + A1 do próprio salão (como Avec/Trinks) | certificado (de memória R$ 150–250/ano, não verificado) | menor para Ricardo | mais fricção para o dono |

## Lacunas no projeto atual
- Dados fiscais do salão em `tenants` (CNPJ, inscrição municipal, regime, município, código de serviço).
- CPF/endereço do cliente (só quando pedir a nota).
- Tabela de notas emitidas (chave, status, XML, PDF, vínculo com `bookings`).
- Segredos cifrados: padrão `createSealer` (`src/server/security/sealed-secret.ts`) e `src/server/deposit/accounts.ts`.
- Card em `src/app/painel/integracoes/page.tsx` seguindo o padrão do Google Agenda.
- `/termos` e `/privacidade`: o app não calcula imposto; responsabilidade tributária é do salão/contador.

## Próximos passos antes de planejar a implementação
1. Decidir entre as opções A, B e C.
2. Testar uma emissão em produção restrita com um e-CPF A1.
3. Validar com contador de 2–3 salões-alvo se precisam de NFS-e para cliente pessoa física.
4. Se seguir, escrever o plano de implementação (MEI e Simples, sem salão-parceiro), lendo antes `node_modules/next/dist/docs/` (AGENTS.md).

## Fontes
FAQ da NFS-e (gov.br/nfse), manual das APIs do Emissor Público Nacional v1.2, NT 008/2026; ajuda.trinks.com, central do AppBeleza, agendapro360.com.br/planos-publicos, saipedido.com.br/alternativa-ao-anota-ai, saipos.com/fiscal/nf/nfce, blog-parceiros.ifood.com.br/nota-fiscal-restaurante.
