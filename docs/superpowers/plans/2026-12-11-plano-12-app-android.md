# Plano 12: App Android (TWA) na Google Play. Plano completo, do código à loja

> **Para quem executa:** use superpowers:executing-plans (ou subagent-driven-development). Os passos usam caixas `- [ ]`.
> As fases A e B são código (Claude faz). As fases C, D, E e F dependem do Ricardo (conta, chave, Play Console, aparelho).
> Cada passo do Ricardo diz **o que fazer, onde e como conferir que deu certo**.

**Meta:** publicar o **Eneven Agenda** na Google Play como app Android que abre o painel em tela cheia, sem barra do
navegador, com notificação de novo agendamento, sem cobrança dentro do app e sem ser recusado na revisão do Google.

**Dois arquivos, o mesmo app:** cada build gera um **`.aab`** (formato exigido para enviar à Google Play) e um
**`.apk`** (instala direto no celular). Enquanto a Play não aprova (conta, teste fechado de 14 dias, revisão: 3 a 5
semanas), o `.apk` é distribuído **pelo Google Drive só para pessoas de confiança** (Trilha APK, abaixo). Quando a Play
aprovar, essas pessoas passam para a versão da loja.

**Arquitetura (não muda):** Trusted Web Activity (TWA) gerada pelo Bubblewrap. O app é só um "lançador" que abre
`https://agenda.eneven.com.br/painel?origem=app` no Chrome do aparelho, em tela cheia. Mesmo servidor, mesmo banco, mesmo
login. **Uma atualização do site vale na hora para o app**, sem enviar versão nova para a Play. Só se gera um `.aab` novo
quando mudar algo do lado Android (ícone, nome, cor, escopo, permissões, nível de API exigido pela Play).

**Tecnologia:** Bubblewrap CLI **1.28.1** (versão mais nova no npm em 11/12/2026; gera `compileSdkVersion 36` e
`targetSdkVersion 36` e usa `minSdkVersion` padrão 24), JDK 17, Android SDK, Next.js 16.4.6 do site (ler
`node_modules/next/dist/docs/` antes de mexer em rotas, como pede o `AGENTS.md`), Vitest, Playwright.

**Fontes deste plano:** `android/twa/README.md` e `android/twa/twa-manifest.json` (o plano antigo, curto), as notas do
segundo cérebro de 19/11 e 02/12/2026 (estado do app e passo a passo da Play), a seção "App Android" do `README.md` e a
leitura do código atual (`src/lib/twa.ts`, `src/lib/assetlinks.ts`, `src/lib/pwa-manifest.ts`, `src/components/pwa/*`,
`src/server/billing/mode.ts`, `src/server/billing/owner-notice.ts`) e do modelo do Bubblewrap 1.28.1.

---

## Fluxo de branches (proteção da produção)

- O serviço `agenda-web` no Easypanel tem **autoDeploy ligado e acompanha a branch `main`** (conferido em 11/12/2026).
  Só o que entra na `main` vai para produção.
- Por isso o trabalho do app vive na branch de integração **`android/integracao`** (criada a partir da `main`, sem
  commits próprios). Os PRs do app apontam para ela, **não** para a `main`: o PR #53 (Fase A e workflow) foi o primeiro.
- Quando tudo estiver pronto e conferido (Fases A, B e o teste no aparelho da Fase E, mais o CI verde), abre-se **um PR
  final `android/integracao` → `main`**, e só então acontece o deploy, com OK do Ricardo e memória da VPS conferida.
- Enquanto isso, `android/integracao` deve ser atualizada com a `main` (merge da `main` nela) para não divergir, e o
  Easypanel **não** deve apontar para ela.
- **Atenção antes do PR final (conferido em 11/12/2026 no Easypanel, só leitura):** a `main` tem o Plano 11 (anamnese por
  serviço, migração `0047`), mas **ele não está em produção**. O deploy de 08/12 19:22 (merge do PR #52) terminou como
  `killed` **no meio do `next build`**, sem erro de código (o log para em "Creating an optimized production build"). O
  site segue no commit `904e28e` (Plano 10A). É o mesmo sintoma do build de 05/12 que derrubou a VPS: **falta memória
  durante o build**. Consequências: (1) o deploy do app levará o Plano 11 junto, com a migração `0047` rodando no início do
  container; (2) **o build pode ser morto de novo**. Antes do PR final: resolver a memória do build (por exemplo, memória
  de build maior ou swap, parar serviços pesados só durante o deploy, ou construir a imagem fora da VPS) e fazer
  backup do banco `agenda-db`. Decisão e execução ficam com o Ricardo.

  **Opções para a memória do build (levantadas em 11/12/2026; VPS com 7,7 GB de RAM, ~3 GB livres, 4 CPUs, disco 59% livre,
  uns 40 serviços no mesmo servidor, o `n8n` e o `eneven-hub` entre os maiores):**
  1. **Construir fora da VPS (recomendada, a mais segura):** o GitHub Actions monta a imagem, publica no `ghcr.io` e o
     Easypanel só puxa a imagem pronta (fonte "imagem" em vez de "GitHub"). A VPS não gasta memória no `next build`. Exige
     mudar a origem do serviço `agenda-web` e desligar o auto deploy por `main`: mudança na produção, só com OK.
  2. **Swap de 4 GB na VPS:** barato e reversível, mas deixa o build lento e pode travar os outros 40 serviços durante o
     deploy. Bom como rede de segurança, não como solução.
  3. **Limitar o consumo do build:** `NODE_OPTIONS=--max-old-space-size=2048` e builds com menos paralelismo no Dockerfile.
     Reduz o pico, mas não garante.
  4. **Parar serviços pesados só durante o deploy** (ex.: `n8n`): funciona, mas derruba automações por alguns minutos.
  **Opção 1, preparada (não ativada):** `.github/workflows/imagem.yml` (manual, só publica a imagem no `ghcr.io`, sem
  deploy). Limites: (a) o GitHub só deixa disparar um workflow manual depois que o arquivo está na `main`, então a primeira
  execução real só acontece depois do merge final; (b) o repositório precisa deixar o pacote acessível ao Easypanel
  (login no ghcr com token de leitura); (c) trocar a fonte do `agenda-web` para imagem é mudança de produção, com OK e
  backup antes. O Dockerfile atual não foi alterado.
  Ordem sugerida: 1 (ou 2 + 3 se quiser mexer pouco), sempre com backup do `agenda-db` antes e num horário de pouco uso.

---

## 0. Onde estamos (conferido em 11/12/2026)

**Já pronto no código (na `main` desde 19/11/2026):**
- Detecção do app (`src/lib/twa.ts`): referrer `android-app://` ou `?origem=app`, guardado em `sessionStorage`, marca o
  `<html>` com `data-app="twa"`. O CSS esconde planos, preços e botões de pagamento (`[data-ocultar-no-app]`) e mostra o
  aviso só do app (`[data-somente-no-app]`).
- `/.well-known/assetlinks.json` a partir de `ANDROID_APP_PACKAGE` e `ANDROID_APP_SHA256_FINGERPRINTS` (404 sem elas,
  validação de formato, testes em `tests/lib/assetlinks.test.ts`).
- Exclusão de conta dentro do app (Configurações > Excluir conta; Mais > Excluir conta) e página pública `/excluir-conta`.
- Faixa "Ativar notificações" só no app (`src/components/pwa/push-prompt.tsx`), pedindo a permissão só no toque.
- `/privacidade`, `/termos` e `/excluir-conta` respondem 200. Push (`PUSH_ENABLED=true` + VAPID) ligado em produção.
- `android/twa/twa-manifest.json` com pacote `br.com.eneven.agenda`.

**Ainda não existe:** conta de desenvolvedor na Play, chave de upload, projeto Android gerado, `.aab`, as duas variáveis
no Easypanel (`assetlinks.json` responde 404), ficha da loja, teste em aparelho real.

**Problemas encontrados na revisão de hoje (o plano antigo não cobria):**

| # | Problema | Consequência se não tratar | Onde é resolvido |
|---|---|---|---|
| P1 | O app captura **todos** os links de `agenda.eneven.com.br` (escopo `/`). | No celular do dono, o link de pagamento do e-mail e a **volta do checkout** do Mercado Pago/Stripe (`/painel/configuracoes/assinatura`) abrem dentro do app, onde a cobrança está escondida: o dono não consegue pagar pelo celular. A página pública do próprio salão também abre no app. | D2, Tarefa A3, A4 |
| P2 | Sem `monochromeIconUrl` no `twa-manifest.json`. | O ícone pequeno da notificação vira um quadrado branco na barra de status. | Tarefa A2 |
| P3 | `minSdkVersion: 21` no manifesto; o padrão do Bubblewrap 1.28.1 é 24. | Aparelhos Android 5/6 sem Chrome atualizado abrem com problema; aumenta a superfície de teste. | D5, Tarefa A1 |
| P4 | Faixa "Instalar app" (`install-hint.tsx`) só some com `display-mode: standalone`. | Se o app abrir no modo de reserva (aba do Chrome, quando o `assetlinks` falha), oferece instalar o PWA por cima do app: dois ícones iguais. | Tarefa A5 |
| P5 | Aviso do app diz "A contratação e a cobrança são feitas pelo site". | Texto que orienta a pagar fora do app pode ser lido como violação da política de pagamentos da Play e recusar a revisão. | D4, Tarefa A6 |
| P6 | Nome "Eneven Agendamentos Inteligentes" tem 32 caracteres. | O título da ficha da Play aceita no máximo 30. | D3 |
| P7 | README fala em Bubblewrap 1.27.0. | Versão antiga; a 1.28.1 já existe. | Tarefa A1 |
| P8 | Atalhos do app (`shortcuts`) vazios no `twa-manifest.json`, mas o manifesto do site tem dois. | Toque longo no ícone não mostra "Agenda de hoje" e "Novo agendamento". | Tarefa A1 |
| P9 | Conta de teste para a revisão da Google não existe. | Teste grátis expira e o revisor vê o painel em somente leitura, ou não consegue entrar: recusa por "acesso ao app". | Fase D, Passo D3 |
| P10 | Migração para São Paulo (Hostinger) está decidida. | Se as duas variáveis do Android não forem copiadas para o servidor novo, o app volta a abrir com barra do navegador no dia da migração. | Seção 9 |

---

## 1. Decisões (o Ricardo confirma antes de começar; recomendação em negrito)

- **D1. Tipo de conta na Play.**
  (a) **Pessoal (CPF), agora.** Nome do Ricardo aparece como desenvolvedor. Exige **teste fechado com 12 testadores
  inscritos por 14 dias seguidos** antes de pedir produção (regra para contas pessoais criadas depois de 13/11/2023;
  conferir na página oficial "App testing requirements for new personal developer accounts" antes de recrutar, porque
  guias antigos dizem 20). Prazo total estimado: 3 a 5 semanas.
  (b) Organização (CNPJ + número D-U-N-S, gratuito, leva até ~30 dias). Aparece "Eneven Tech" e não exige os 12
  testadores. Só vale se o CNPJ sair logo (nota de formalização está "em estudo").
  **Recomendação: (a)**, e migrar para organização depois (a Play permite transferir o app entre contas).
- **D2. Quais links abrem o app** (resolve P1).
  (a) Site inteiro (como está). (b) **Só `/painel…`** (`fullScopeUrl` = `https://agenda.eneven.com.br/painel`).
  Com (b), o Bubblewrap põe `android:pathPrefix="/painel"` no filtro de links; login, cadastro e páginas públicas dos
  salões abrem no Chrome quando vêm de um link externo; dentro do app, as telas de login continuam em tela cheia (a tela
  cheia depende do domínio verificado, não do caminho). Os links de cobrança dos e-mails passam a usar `/ir_assinatura` (fora do
  `/painel`), que abre no Chrome. **Recomendação: (b).**
- **D3. Nomes.** Título da ficha na Play (máx. 30): **"Eneven Agenda: Agendamentos"** (27). Nome no ícone
  (`launcherName`): **"Eneven Agenda"** (13; alguns lançadores cortam acima de 12, conferir no aparelho; plano B
  "Agenda Eneven" corta do mesmo jeito, então manter). Nome do app no Android (`name`): **"Eneven Agenda"**.
- **D4. Texto do aviso de cobrança dentro do app** (resolve P5). Trocar por um texto neutro, sem dizer onde pagar:
  **"Nesta versão do aplicativo não é possível ver nem alterar o plano. O seu acesso e a sua agenda continuam
  funcionando normalmente."** Quem precisa pagar recebe o link por e-mail (comunicação fora do app é permitida).
  Ligar ou não um link para o site fica para depois da primeira aprovação (risco na revisão).
- **D5. Android mínimo.** **`minSdkVersion: 24` (Android 7.0)**, padrão do Bubblewrap 1.28.1. Cobre quase todos os
  aparelhos em uso no Brasil; abaixo disso o Chrome já não atualiza.
- **D6. Países.** **Só Brasil** na primeira versão (preço, idioma, LGPD e textos são todos do Brasil).
- **D7. Onde gerar o `.aab`.** (a) **GitHub Actions** (workflow manual; JDK 17 e Android SDK já vêm no
  `ubuntu-latest`; o Ricardo não instala Android SDK nem Bubblewrap no notebook, só o JDK para criar a chave).
  (b) No notebook do Ricardo (instala JDK 17, Android SDK pelo Bubblewrap e Node). **Recomendação: (a).**
- **D8. Declarações da Play** (respostas propostas na Fase D; o Ricardo confere porque é ele quem assina):
  recursos financeiros = **nenhum** (o app não empresta, não investe, não é carteira; o sinal Pix é pagamento de serviço
  presencial feito pelo cliente na página pública, fora do app); app de saúde = **não** (a ficha de anamnese é cadastro
  de atendimento estético, não monitora saúde nem é dispositivo médico), mas a segurança de dados **declara "Informações
  de saúde"** por causa da anamnese.

- **D9. Assinatura do APK do Drive e passagem para a Play.** O Android só atualiza um app por cima de outro se os dois
  forem assinados pela mesma chave. O `.apk` do workflow é assinado pela **chave de upload**; o app baixado da Play é
  assinado pela **chave de assinatura da Play**. Então:
  (a) **Chaves diferentes (padrão da Play).** Quem instalou o APK do Drive precisa **desinstalar e instalar pela Play**
  quando ela sair. Não perde nada: login, agenda e dados ficam no servidor e no Chrome; só precisa tocar de novo em
  "Ativar notificações". Simples e seguro.
  (b) Mesma chave nos dois: no primeiro envio à Play, escolher "usar minha própria chave de assinatura" (ferramenta PEPK)
  e enviar a chave de upload como chave do app. A versão da Play atualiza por cima do APK sem desinstalar, mas a chave
  que assina o app para sempre passa a ficar também no GitHub, e o Google deixa de poder redefinir a chave de upload do
  mesmo jeito.
  **Recomendação: (a)**, porque serão poucas pessoas e a troca leva um minuto.
- **D10. Cobrança no APK do Drive.** O APK é o mesmo app e esconde a cobrança como a versão da Play. Mostrar a cobrança
  só no APK exigiria um segundo endereço de abertura e dois builds diferentes. **Recomendação: manter igual**; quem
  precisa pagar recebe o link por e-mail, que abre no navegador.

---

## 2. Restrições globais

- **Nada muda para quem usa o site no navegador.** Tudo o que é só do app depende de `html[data-app="twa"]`. Testes
  existentes de `tests/lib/twa.test.ts`, `tests/lib/assetlinks.test.ts` e `tests/panel/banners.test.ts` não são editados,
  salvo mudança de comportamento de propósito (com justificativa no commit).
- **Nunca no Git:** `*.keystore`, `*.jks`, senhas, `keystore.properties`, `.aab`, `.apk` (já no `android/twa/.gitignore`).
  No GitHub Actions a chave entra só por *secrets*; o workflow nunca imprime nem publica a chave como artefato.
- **Pacote `br.com.eneven.agenda` é permanente** depois do primeiro envio à Play. Não trocar.
- **APK só por link restrito do Google Drive**, compartilhado por e-mail com pessoas escolhidas. Nunca link público,
  nunca em grupo de WhatsApp aberto, nunca em site. Um APK solto na internet pode ser copiado, alterado e reenviado
  como se fosse da Eneven.
- **`appVersionCode` sempre sobe** a cada `.aab` enviado (1, 2, 3…). A Play recusa código repetido ou menor.
- Textos em português do Brasil; área de toque mínima de 44 px; claro e escuro.
- Nada de push, merge, deploy ou envio à Play sem o OK do Ricardo. Antes de deploy, conferir memória livre da VPS (o build
  de 05/12 derrubou o servidor).
- CI (`lint`, `typecheck`, `test`, `test:pg`, `e2e`) passa antes do PR.

## 3. Mapa de arquivos

- Modificar: `android/twa/twa-manifest.json`, `android/twa/README.md`, `src/server/billing/mode.ts`,
  `src/server/billing/owner-notice.ts`, `src/app/painel/configuracoes/assinatura/page.tsx`,
  `src/components/pwa/install-hint.tsx`, `scripts/pwa/sw.template.js`, o script de marca que gera os ícones
  (`pnpm brand`), `README.md`.
- Criar: `src/app/ir_assinatura/route.ts` (atalho fora do `/painel`), `src/lib/billing-link.ts`, `public/app-icons/calendar-v1-monochrome.png`
  (gerado), `.github/workflows/android.yml`, `tests/e2e/loja-play-shots.spec.ts` (fora da suíte padrão),
  `tests/billing/return-url.test.ts`, `tests/lib/install-hint-twa.test.ts` (ou caso novo em teste de componente).

---

## Fase A: Código do site (Claude)

### Tarefa A1: Atualizar o `twa-manifest.json`  ✅ feita em 11/12/2026 (README da pasta ainda por reescrever)

**Arquivos:** `android/twa/twa-manifest.json`, `android/twa/README.md`.

- [ ] **Passo 1:** aplicar as decisões:
  - `"name": "Eneven Agenda"`, `"launcherName": "Eneven Agenda"` (D3).
  - `"minSdkVersion": 24` (D5).
  - `"fullScopeUrl": "https://agenda.eneven.com.br/painel"` (D2-b). Manter `"startUrl": "/painel?origem=app"`.
  - `"monochromeIconUrl": "https://agenda.eneven.com.br/app-icons/calendar-v1-monochrome.png"` (Tarefa A2).
  - `"appVersionName": "1.0.0"`, `"appVersionCode": 1`.
  - `"shortcuts"`: os dois do manifesto do site, com `origem=app` para manter a detecção mesmo que o referrer falhe:
    `{"name":"Agenda de hoje","shortName":"Hoje","url":"https://agenda.eneven.com.br/painel?view=dia&origem=app","chosenIconUrl":"https://agenda.eneven.com.br/app-icons/calendar-v1-192.png"}` e
    `{"name":"Novo agendamento","shortName":"Novo","url":"https://agenda.eneven.com.br/painel?novo=1&origem=app","chosenIconUrl":"https://agenda.eneven.com.br/app-icons/calendar-v1-192.png"}`.
  - Manter: `display: standalone`, `fallbackType: customtabs` (nunca `webview`: o login com Google é bloqueado em WebView),
    `enableNotifications: true`, cores, `signingKey.alias: eneven-agenda`, `alphaDependencies` desligado,
    `isChromeOSOnly`/`isMetaQuest` falsos, `features: {}` (sem localização, sem Play Billing).
- [ ] **Passo 2:** conferir o JSON (`node -e "JSON.parse(require('fs').readFileSync('android/twa/twa-manifest.json'))"`).
- [ ] **Passo 3:** README do `android/twa`: trocar 1.27.0 por 1.28.1, explicar o escopo `/painel`, o ícone
  monocromático, o workflow (Tarefa B1) e apontar para este plano.
- [ ] **Passo 4: commit** `chore(android): manifesto da TWA com escopo /painel, ícone de notificação e atalhos`.

### Tarefa A2: Ícone monocromático da notificação  ✅ feita em 11/12/2026 (gerado por `scripts/pwa/make-monochrome-icon.mjs`)

**Arquivos:** script de marca (o mesmo que gera `public/brand/` a partir de `marca/logo.png`; conferir em `scripts/`),
`public/app-icons/calendar-v1-monochrome.png`, `scripts/pwa/sw.template.js`.

- [ ] **Passo 1:** gerar `calendar-v1-monochrome.png` 512×512: silhueta **branca e opaca sobre fundo transparente**, só o
  símbolo (sem texto), com margem de ~15%. O Android usa só o canal alfa: qualquer pixel semi-transparente vira borrão.
  Como `public/app-icons/` vai para o Git (ao contrário de `public/brand/`), gerar uma vez e versionar.
- [ ] **Passo 2:** no service worker, `showNotification(title, { body, icon: "/brand/icon-192.png", badge: "/app-icons/calendar-v1-monochrome.png", … })`
  (o `badge` é o ícone pequeno no Chrome comum do Android; no app, quem manda é o `ic_notification_icon` que o Bubblewrap
  gera do `monochromeIconUrl`). Incluir o arquivo na lista de cache se a lista for de arquivos usados offline.
- [ ] **Passo 3:** teste: o arquivo existe, é PNG 512×512 com canal alfa (ler o cabeçalho com `sharp`, já usado no
  projeto) e o `sw.template.js` cita o `badge`.
- [ ] **Passo 4:** **o ícone precisa estar em produção antes do build da Tarefa B1** (o Bubblewrap baixa os ícones pela
  URL). Anotar na descrição do PR.
- [ ] **Passo 5: commit** `feat(pwa): ícone monocromático para notificações`.

### Tarefa A3: Atalho `/ir_assinatura` fora do escopo do app  ✅ feita em 11/12/2026

**Decisão de rumo:** o endereço é `/ir_assinatura` (com sublinhado), não `/assinatura`. Qualquer rota nova no topo
disputa com `/[slug]` (página pública do salão); um salão que já se chame "assinatura" perderia a página. O link público
de salão só aceita `a-z`, `0-9` e hífen, então um endereço com sublinhado **nunca** colide, hoje ou depois.

**Arquivos:** `src/app/ir_assinatura/route.ts`, `src/lib/billing-link.ts`; testes `tests/billing/billing-link.test.ts`
e E2E em `tests/e2e/app-android.spec.ts`.

- [x] `GET /ir_assinatura` responde **307** com `Location: /painel/configuracoes/assinatura` (relativo, para o host
  interno do container nunca vazar atrás do proxy), `Cache-Control: no-store`, e **não repassa nenhum parâmetro** do
  pedido (sem redirecionamento aberto). Sem sessão, o painel leva ao login (o login hoje não guarda o destino; já era
  assim com o link antigo, não é regressão).
- [x] Testes: status, cabeçalhos, destino fixo, endereço fora de `/painel`, impossibilidade de colidir com slug de salão,
  e E2E: a página pública de um salão continua abrindo.

### Tarefa A4: Links dos e-mails usam `/ir_assinatura`  ✅ feita em 11/12/2026

**Decisão de rumo (cuidado com produção):** **só o link dos e-mails mudou.** O endereço de retorno do checkout
(`billingReturnUrl`, `back_url` do Mercado Pago, `success_url` do Stripe com `?stripe=ok`, `StripeCheckout`) **não foi
tocado**: é código de cobrança real, e a volta já abre no navegador porque o clique acontece dentro do Chrome (o Android
só entrega ao app links vindos de outro aplicativo). O caso restante (app do Mercado Pago devolvendo o usuário) cai no app
depois de o pagamento já ter sido feito: sem perda.

- [x] `src/server/billing/owner-notice.ts`: os cinco avisos (fim do teste, renovação, atraso, desconto, aviso geral)
  levam por `${APP_URL}/ir_assinatura`.
- [x] Teste existente ajustado **de propósito** (`tests/billing/trial-notices.test.ts`: o link esperado mudou) e teste
  novo que percorre os cinco avisos conferindo texto e HTML (e que o caminho antigo não aparece).
- [ ] **Teste no aparelho (E11):** com o app instalado, tocar no link do e-mail: tem que abrir no Chrome com a cobrança
  visível. Se o Android entregar ao app, plano B: servir a página de assinatura também em `/ir_assinatura` (sem
  redirecionar), reaproveitando o componente.

### Tarefa A5: Faixa "Instalar app" nunca aparece dentro do app  ✅ feita em 11/12/2026

**Arquivos:** `src/components/pwa/install-hint.tsx`.

- [ ] **Passo 1: teste que falha:** com `document.documentElement.dataset.app = "twa"`, a faixa não renderiza (nem o
  botão do Android nem a instrução do iPhone).
- [ ] **Passo 2:** em `canOfferInstall()`, voltar `false` quando `document.documentElement.getAttribute("data-app") === "twa"`
  (o script do `<head>` roda antes da hidratação, então o atributo já existe). Reforço sem JS: envolver a faixa com
  `HIDE_IN_APP`.
- [ ] **Passo 3: commit** `fix(pwa): não oferecer instalar o PWA dentro do app Android`.

### Tarefa A6: Texto neutro do aviso de cobrança (D4)  ✅ feita em 11/12/2026

**Arquivos:** `src/app/painel/configuracoes/assinatura/page.tsx`; teste que procura o texto (se existir).

- [ ] **Passo 1:** trocar o parágrafo da seção `plano-no-app` pelo texto de D4. Conferir com `grep -rn "fora do aplicativo\|pelo site" src`
  se há outro texto do app que oriente a pagar fora.
- [ ] **Passo 2:** revisar telas visíveis no app que falam de plano: aviso "Seu teste grátis termina em X dias"
  (`src/app/painel/page.tsx`, informativo, pode ficar), "O lembrete de 2 horas exige plano Profissional ou Studio"
  (`whatsapp-settings-form.tsx`, informativo, sem preço e sem botão: pode ficar). Nenhum preço (`R$ … /mês`) pode aparecer
  no app fora de `[data-ocultar-no-app]`: conferir com o E2E da Tarefa A7.
- [ ] **Passo 3: commit** `fix(app): aviso de plano neutro dentro do app Android`.

### Tarefa A7: E2E "modo app" e capturas para a loja  ✅ feita em 11/12/2026 (13 testes E2E; 8 capturas 1080×1920)

**Arquivos:** caso novo em `tests/e2e/` (suíte padrão) e `tests/e2e/loja-play-shots.spec.ts` (só com
`playwright.capturas.config.ts`).

- [ ] **Passo 1 (suíte padrão):** abrir `/painel?origem=app` como dono (estabelecimento da rota de apoio) e conferir:
  `html[data-app="twa"]`; em `/painel/configuracoes/assinatura` não há preço, botão "Assinar", Pix, boleto nem cartão, e
  aparece o aviso de D4; a faixa de instalar não aparece; a faixa "Ativar notificações" aparece; navegar para outra tela
  mantém o modo app (o `sessionStorage` segura); abrir a mesma URL **sem** `origem=app` em outro contexto mostra a
  cobrança normal.
- [ ] **Passo 2 (capturas):** viewport 360×640 com `deviceScaleFactor: 3` (sai 1080×1920, proporção 9:16 aceita pela
  Play), tema claro, com `?origem=app`, dados de demonstração bonitos (nomes fictícios, nada de dado real). Telas: agenda
  do dia, agenda da semana, novo agendamento, ficha do cliente, financeiro, página pública do salão (vista do celular),
  configurações de notificações, visão geral. Saída em `SHOTS_DIR/loja-play/`. Sem barra de status falsa.
- [ ] **Passo 3: commit** `test(app): modo app Android no E2E e capturas para a ficha da Play`.

### Tarefa A8: Atalho "Novo agendamento" e botão Voltar do Android

- [x] **Achado de QA:** o atalho "Novo agendamento" do ícone (`/painel?novo=1`, que já existia no manifesto do PWA) **não
  fazia nada**: a agenda ignorava o parâmetro. Corrigido em 11/12/2026: `src/app/painel/page.tsx` lê `novo=1` e
  `AgendaScreen` abre o diálogo (`openNewOnLoad`), **nunca em somente leitura**. Vale para o PWA e para o app.
- [ ] Botão Voltar do Android (verificar e corrigir só se precisar):

- [ ] **Passo 1:** listar diálogos e folhas do painel (novo agendamento, detalhes do agendamento, filtros). Na TWA, o
  Voltar do Android volta o histórico do navegador; se o diálogo não muda a URL, Voltar **sai da tela** em vez de fechar o
  diálogo, e na primeira tela **fecha o app**.
- [ ] **Passo 2:** decidir no teste do aparelho (E9). Se incomodar, abrir o diálogo com `?novo=1` (o padrão
  `/painel?novo=1` já existe nos atalhos) para que Voltar o feche. Não fazer antes de ver no aparelho.

### Tarefa A9: Verificação final da fase A

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` passando.
- [ ] PR com as tarefas A1–A7, descrição dizendo "o ícone monocromático precisa estar em produção antes do build".
- [ ] Depois do merge e do deploy (com OK do Ricardo): abrir
  `https://agenda.eneven.com.br/app-icons/calendar-v1-monochrome.png` (200) e `https://agenda.eneven.com.br/ir_assinatura`
  (redireciona).

### Registro de QA da Fase A (11/12/2026)

| Camada | O que cobre | Onde |
|---|---|---|
| Unitário | `twa-manifest.json`: pacote, nomes ≤ limite da Play, escopo `/painel`, minSdk 24, `customtabs`, sem segredos, ícones existem, atalhos com `origem=app`, `.gitignore` bloqueia chave/aab/apk, cores iguais às do PWA | `tests/android/twa-manifest.test.ts` |
| Unitário | Ícone monocromático: PNG 512×512, só branco opaco/transparente, margem, cobertura; `badge` no service worker | `tests/android/icons.test.ts` |
| Unitário | Link `/ir_assinatura`: fora de `/painel`, impossível de colidir com slug de salão, 307 relativo, sem repassar parâmetros; os 5 e-mails ao dono usam o link novo | `tests/billing/billing-link.test.ts` |
| Unitário | `isInsideAndroidApp` | `tests/lib/twa-inside.test.ts` |
| E2E (Chromium) | Dentro do app: sem `R$`, `/mês`, Pix, boleto, cartão nem botão de assinar, só o aviso neutro; navegador comum igual a antes; modo app vale na aba e **não vaza** para outra; conta em atraso sem link de cobrança no app; faixa de instalar some no app; `/ir_assinatura`; página pública do salão continua abrindo; atalhos `?novo=1` e `?view=dia` | `tests/e2e/app-android.spec.ts` (13 testes) |
| Mutação | Teste da faixa de instalar **falha** sem a correção e passa com ela (conferido) | — |
| Capturas | 8 telas 1080×1920 em modo app, dados fictícios | `tests/e2e/loja-play-shots.spec.ts` (só com `SHOTS_DIR`) |

**Riscos que só o aparelho resolve (já nas Fases E/G):**
- **Escopo `/painel` e telas de login.** Com `fullScopeUrl` em `/painel`, o login (`/entrar`) fica fora do caminho do
  app. O Chrome valida a TWA pela **origem** (Digital Asset Links), então a tela cheia deveria continuar; mas se o login
  aparecer com a barra do navegador, voltar `fullScopeUrl` para `https://agenda.eneven.com.br/` e aceitar que o link do
  e-mail passe pelo app (ou tratar só esse caso). Conferir em **E2** e **E4**.
- **Menu Configurações no app**: ✅ o item "Plano e faturas" agora fica escondido no app (`hideInApp` em `SettingsRow`,
  coberto por teste E2E). A tela em si continua existindo só com o aviso neutro, caso alguém abra o endereço direto.
- O login não guarda o destino (`/entrar` sem `next`): quem clica no e-mail sem sessão cai no painel, não na assinatura.
  Já era assim; melhoria opcional futura.

---

## Fase B: Projeto Android e build (Claude prepara, Ricardo põe as senhas)

### Tarefa B1: Workflow `android.yml` no GitHub Actions (D7-a)  ✅ escrito em 11/12/2026, **ainda não executado** (precisa dos segredos da Fase C)

**Arquivos:** `.github/workflows/android.yml`.

- [ ] **Passo 1:** workflow só manual (`workflow_dispatch`), com entrada `version_code` (número) e `version_name`.
  Permissões `contents: read`. Nunca roda em PR (PR de fora não pode ver os *secrets*).
- [ ] **Passo 2:** passos:
  1. `actions/checkout`, `actions/setup-java` (Temurin 17), `actions/setup-node` (24).
  2. `npm i -g @bubblewrap/cli@1.28.1` (versão fixa: nunca `latest`).
  3. Escrever `~/.bubblewrap/config.json` com `{"jdkPath": "$JAVA_HOME", "androidSdkPath": "$ANDROID_HOME"}` para o
     Bubblewrap **não perguntar** se deve baixar JDK/SDK; `yes | sdkmanager --licenses`.
  4. Restaurar a chave: `echo "$ANDROID_UPLOAD_KEYSTORE_BASE64" | base64 -d > android/twa/android.keystore`.
  5. Ajustar `appVersionCode`/`appVersionName` no `twa-manifest.json` a partir das entradas (com `jq`), dentro do job.
  6. `cd android/twa && bubblewrap update --skipVersionUpgrade` e `bubblewrap build --skipPwaValidation`, com
     `BUBBLEWRAP_KEYSTORE_PASSWORD` e `BUBBLEWRAP_KEY_PASSWORD` vindos dos *secrets*.
  7. Conferências automáticas (falham o job): `grep "targetSdkVersion 36" app/build.gradle`; permissões do APK
     (`$ANDROID_HOME/build-tools/*/aapt2 dump permissions app-release-signed.apk`) só podem ser `INTERNET`,
     `POST_NOTIFICATIONS` e as que o Bubblewrap põe para a delegação; `pathPrefix="/painel"` no `AndroidManifest.xml`
     gerado; imprimir o SHA-256 do certificado do APK (`apksigner verify --print-certs`), que é público.
  8. Renomear e publicar como artefato (retenção 7 dias) só os dois arquivos, com a versão no nome:
     `eneven-agenda-<version_name>-play.aab` e `eneven-agenda-<version_name>.apk`. Gerar também
     `eneven-agenda-<version_name>.apk.sha256` (resumo do arquivo, para conferir que o arquivo do Drive é o original).
  9. Passo final `always()`: apagar `android.keystore` do disco.
- [ ] **Passo 3:** se o Bubblewrap pedir interação mesmo assim (acontece em versões novas), plano B: gerar o projeto uma
  vez, versionar `android/twa/app/` **sem** a chave (tirar `app/` do `.gitignore`) e trocar os passos 6 por
  `./gradlew bundleRelease assembleRelease` com assinatura por variáveis de ambiente.
- [x] **Passo 4:** escrito em `.github/workflows/android.yml` (YAML e cada bloco de shell validados por sintaxe; nunca
  executado de verdade). Diferenças em relação ao rascunho acima, conferidas no código do Bubblewrap 1.28.1: o `build`
  recusa-se a rodar sem perguntas se o `twa-manifest.json` mudou depois do `update` (por isso a versão é aplicada com
  `jq` **antes** do `update`); as senhas vão por `BUBBLEWRAP_KEYSTORE_PASSWORD`/`BUBBLEWRAP_KEY_PASSWORD` e são repassadas
  por linha de comando, então **não podem ter aspas, `$`, crase nem barra invertida**; o workflow confere os ícones no ar
  (200), `targetSdk 36`, `pathPrefix="/painel"`, `POST_NOTIFICATIONS`, pacote e versão do APK pelo `aapt2` e **falha** se
  houver permissão sensível (câmera, localização, contatos, SMS, armazenamento, AD_ID...). A impressão digital que ele
  imprime no resumo já vem no formato `AA:BB:...` da variável do servidor.
- [ ] **Primeira execução real (com o Ricardo):** o plano B do Passo 3 continua valendo se o Bubblewrap perguntar algo.

**Secrets que o Ricardo cria no GitHub (Settings > Secrets and variables > Actions), nunca no chat:**
`ANDROID_UPLOAD_KEYSTORE_BASE64` (o arquivo da chave em base64: `base64 -w0 android.keystore`, no Windows
`certutil -encode`), `BUBBLEWRAP_KEYSTORE_PASSWORD`, `BUBBLEWRAP_KEY_PASSWORD`.

**Se D7 = (b), notebook:** instalar JDK 17 (Temurin), Node 24, `npm i -g @bubblewrap/cli@1.28.1`, deixar o Bubblewrap
baixar o Android SDK na primeira execução (~1 GB), e rodar os mesmos comandos do passo 6 dentro de `android/twa`.

---

## Trilha APK pelo Google Drive (Ricardo; paralela à Play)

Serve para você e para pessoas de confiança usarem o app **já**, enquanto a Play não aprova. Precisa da Fase A em
produção, do workflow da Fase B, da chave (C2 a C4) e da verificação de desenvolvedor (G1). **Não precisa** do app criado
na Play.

- [ ] **G1. Verificação de desenvolvedor do Android (obrigatória para APK fora da loja).** Desde 30/09/2026, no Brasil, o
  Android certificado só instala APK de desenvolvedor verificado na Google, com o **nome do pacote registrado**. Fazer
  pela mesma conta da C1 (o cadastro na Play já verifica a identidade) e registrar `br.com.eneven.agenda` com o SHA-256
  da **chave de upload** (é ela que assina o APK). **Conferir na hora a tela e as regras atuais**: elas mudaram em 2026
  e o plano não presume o caminho exato. Sem isso, o celular pode recusar a instalação.
- [ ] **G2. Variáveis no Easypanel só com a chave de upload, por enquanto:**
  `ANDROID_APP_PACKAGE=br.com.eneven.agenda` e `ANDROID_APP_SHA256_FINGERPRINTS=<SHA-256 da chave de upload>`.
  Reimplantar e conferir o `assetlinks.json` (as três conferências de D3, menos a do Play Console). Sem isso o APK abre
  com a barra do navegador. Quando a Play gerar a chave dela (D2), **acrescentar** a da Play depois de uma vírgula, sem
  tirar a de upload (o APK do Drive continua funcionando enquanto alguém usar).
- [ ] **G3. Gerar** pelo workflow (`version_code` 1, `version_name` 1.0.0) e baixar o artefato.
- [ ] **G4. Testar primeiro no seu celular** (Fase E, itens E2 a E16, com o APK em vez do Teste interno). Só distribuir
  se E2 (tela cheia), E4 (login), E5 (cobrança escondida) e E6 (notificações) passarem.
- [ ] **G5. Google Drive:** pasta "Eneven Agenda - App Android (restrito)" na conta da Eneven. Subir o `.apk` e o
  `.sha256`. Compartilhar **por pessoa** (e-mail), como Leitor, com "Qualquer pessoa com o link" **desligado**. A opção
  de leitores poderem baixar precisa ficar **ligada** (sem download não instala). Anotar numa planilha quem
  recebeu, aparelho e data: é a lista para avisar das atualizações e da passagem para a Play.
- [ ] **G6. Mensagem para quem vai instalar** (pronta para enviar):
  > Oi! Segue o app Android da Eneven Agenda, versão de teste antes de sair na Play Store.
  > 1. Abra o link no celular e toque em **Baixar**.
  > 2. Abra o arquivo baixado (pela notificação ou pelo app Arquivos).
  > 3. Se aparecer "Por segurança, seu telefone não tem permissão para instalar apps desta fonte", toque em
  >    **Configurações**, ligue **Permitir desta fonte** e volte.
  > 4. Se o Play Protect avisar que o app é desconhecido, toque em **Mais detalhes > Instalar mesmo assim**.
  > 5. Abra o app, entre com o mesmo e-mail e senha do site e toque em **Ativar notificações**.
  > Precisa de Android 7 ou mais novo e do Chrome atualizado. Depois de instalar, pode desligar de novo o "Permitir desta
  > fonte". Quando o app sair na Play Store eu te aviso para trocar.
- [ ] **G7. Atualizações do APK:** quase nunca são necessárias, porque o app abre o site e as melhorias chegam sozinhas.
  Quando houver APK novo (ícone, nome, exigência do Android), gerar com `version_code` maior, **substituir o arquivo na
  mesma pasta** (mesmo link) e avisar a lista. O APK novo instala por cima do antigo (mesma chave), sem perder nada.
- [ ] **G8. Passagem para a Play** (D9-a), quando a versão de produção ou o teste fechado estiver disponível:
  avisar cada pessoa da lista para **desinstalar o APK e instalar pela Play** (link da loja ou do teste fechado). Sem
  desinstalar, a Play mostra "app não instalado"/conflito de assinatura. Aproveitar: essas pessoas podem ser os
  **testadores do teste fechado** (F1), se entrarem pelo link de aceite da Play. Depois que todos passarem, tirar o APK
  do Drive (G9).
- [ ] **G9. Encerrar a trilha:** apagar o arquivo do Drive, mas **manter** o SHA-256 da chave de upload na variável
  `ANDROID_APP_SHA256_FINGERPRINTS` (é o que faz os APKs de teste futuros abrirem em tela cheia).

---

## Fase C: Conta e chave (Ricardo)

> **Atalho (testado com `gh` simulado):** `scripts/android/criar-chave.sh`, rodado no computador do Ricardo, cria a chave de
> upload, pede a senha no terminal (sem aparecer na tela), cadastra os 3 segredos no GitHub com `gh secret set` e mostra a
> impressão digital SHA-256. Requer JDK 17 e `gh auth login`. A senha e a chave nunca passam pelo chat nem pelo Git. O
> backup do `android.keystore` e da senha, em 2 lugares, continua manual e obrigatório.

- [ ] **C1. Conta de desenvolvedor** em `play.google.com/console/signup`, com uma conta Google que será a dona do app para
  sempre (sugestão: `eneventech@gmail.com`, a mesma do Search Console, e não a pessoal).
  - Tipo conforme D1. Taxa única de US$ 25 em cartão de crédito (pré-pago costuma ser recusado).
  - Verificação de identidade (documento com foto, nome igual ao do perfil de pagamentos), telefone e e-mail de contato.
  - **Verificação de aparelho:** contas novas precisam confirmar acesso a um Android físico pelo app **Google Play Console**
    instalado no celular, entrando com a mesma conta.
  - E-mail de contato que aparece na loja: usar um da Eneven (ex.: contato@eneven.com.br), não o pessoal.
  - Conferir: o Console mostra a conta como verificada. Leva de horas a alguns dias.
- [ ] **C2. Instalar só o JDK 17** no notebook (Temurin, `adoptium.net`) para ter o `keytool`. Conferir: `keytool -help`.
- [ ] **C3. Criar a chave de upload** fora da pasta do repositório:
  `keytool -genkeypair -v -keystore android.keystore -alias eneven-agenda -keyalg RSA -keysize 2048 -validity 10000`
  - Senha forte (gerenciador de senhas). Mesma senha para keystore e chave simplifica (o Bubblewrap pede as duas).
  - Nome/organização: "Eneven Tech", cidade, estado, país `BR`.
  - **Backup em dois lugares** (gerenciador de senhas como anexo + um segundo local criptografado). Perder a chave de
    upload não perde o app (com Play App Signing o Google redefine), mas trava as atualizações por dias.
  - Anotar o SHA-256 da chave de upload: `keytool -list -v -keystore android.keystore -alias eneven-agenda`
    (linha `SHA256:`). Esse número é público, pode vir para o chat.
- [ ] **C4. Secrets no GitHub** (ver Fase B). Conferir: rodar o workflow com `version_code=1`, baixar o artefato.

---

## Fase D: Play Console (Ricardo, com textos prontos daqui)

- [ ] **D1. Criar o app:** nome "Eneven Agenda: Agendamentos" (D3), idioma padrão Português (Brasil), tipo App,
  **Gratuito** (um app gratuito nunca pode virar pago; está certo, a cobrança é no site), aceitar as declarações.
- [ ] **D2. Play App Signing:** aceitar que o Google gere e guarde a chave de assinatura do app (padrão). Enviar o primeiro
  `.aab` em **Teste interno** (sai em minutos, sem revisão longa). Depois, em *Teste e lançamento > Configuração > Integridade
  do app > Assinatura de apps*, copiar o **SHA-256 do certificado da chave de assinatura do app** (é diferente do da chave
  de upload).
- [ ] **D3. Variáveis no Easypanel** (serviço `agenda-web`; se a Trilha APK já criou as variáveis em G2, só **acrescentar**
  a impressão digital da Play depois de uma vírgula):
  `ANDROID_APP_PACKAGE=br.com.eneven.agenda` e
  `ANDROID_APP_SHA256_FINGERPRINTS=<SHA-256 da chave de assinatura da Play>,<SHA-256 da chave de upload>`
  (as duas: a da Play vale para o app baixado da loja; a de upload, para o `.apk` de teste do workflow). Formato
  `AA:BB:…` com 32 pares; o site recusa formato errado e responde 404 (melhor do que um arquivo inválido).
  Reimplantar e conferir:
  1. `https://agenda.eneven.com.br/.well-known/assetlinks.json` responde 200, `Content-Type: application/json`, **sem
     redirecionamento**, com o pacote e as duas impressões digitais.
  2. Ferramenta do Google: `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://agenda.eneven.com.br&relation=delegate_permission/common.handle_all_urls`
     lista o pacote.
  3. Play Console > *Aumentar o público > Links diretos (Deep links)* mostra o domínio como verificado.
  O registro DNS de `agenda` está sem proxy do Cloudflare (padrão do Ricardo); se um dia ligar o proxy, conferir que o
  Cloudflare não bloqueia o robô do Google nesse caminho.
- [ ] **D4. Conta de teste para a revisão** (resolve P9). Criar pelo próprio site um estabelecimento "Studio Demonstração
  Revisão" com e-mail novo só para isso (ex.: `revisao-play@eneven.com.br`, com caixa que funcione), confirmar o e-mail,
  cadastrar 4–6 serviços, 2 profissionais, 10–15 agendamentos fictícios na semana e 5 clientes fictícios. No `/admin`,
  **estender o teste por 1 ano** (senão vira somente leitura no meio da revisão). Sem verificação em duas etapas.
  Em *Conteúdo do app > Acesso ao app*: "Todas ou algumas funcionalidades são restritas", com e-mail, senha e a instrução
  "Entre com e-mail e senha (não use o botão do Google). O painel abre na agenda do dia." Usar a mesma conta no
  *Relatório de pré-lançamento > Credenciais*. O robô de pré-lançamento toca em tudo: depois de cada envio, conferir se a
  conta continua de pé e recriar os agendamentos se precisar (para apagar o estabelecimento ele teria que digitar
  EXCLUIR e a senha, o que é improvável).
- [ ] **D5. Conteúdo do app (formulários):**
  - **Política de privacidade:** `https://agenda.eneven.com.br/privacidade`.
  - **Anúncios:** o app **não** contém anúncios.
  - **ID de publicidade:** não usa (o Bubblewrap não declara `AD_ID`; o Pixel da Meta fica só na landing
    `agendamento.eneven.com.br`, fora do app).
  - **Classificação de conteúdo (IARC):** categoria "Utilitário, produtividade, comunicação ou outro"; sem violência,
    sexo, drogas, jogos de azar; "usuários interagem/compartilham conteúdo": **sim** (o salão publica a página pública e
    troca mensagens com clientes por WhatsApp/e-mail); compras digitais: não. Resultado esperado: Livre/L.
  - **Público-alvo:** 18 anos ou mais. Não é para crianças.
  - **App de notícias:** não. **Apps governamentais:** não. **Recursos financeiros:** nenhum (D8). **Saúde:** não (D8).
  - **Exclusão de conta:** "Sim, dentro do app e pela web"; URL `https://agenda.eneven.com.br/excluir-conta`.
  - **Segurança dos dados** (proposta; o Ricardo confere com `/privacidade`):

    | Tipo de dado | Coletado | Compartilhado | Finalidade | Opcional |
    |---|---|---|---|---|
    | Nome | sim | não | Funcionalidade do app, gerenciamento de conta | não |
    | E-mail | sim | não | Funcionalidade, gerenciamento de conta, comunicações | não |
    | Telefone | sim | não | Funcionalidade (lembretes por WhatsApp) | sim |
    | IDs do usuário (conta) | sim | não | Funcionalidade, gerenciamento de conta, segurança | não |
    | Informações de saúde (ficha de anamnese) | sim | não | Funcionalidade | sim |
    | Histórico de compras (agendamentos e pagamentos registrados) | sim | não | Funcionalidade | sim |
    | Fotos (logo, fotos do salão e dos serviços) | sim | não | Funcionalidade | sim |
    | IDs do dispositivo (inscrição de notificações) | sim | não | Funcionalidade (avisos) | sim |
    | Registros de falhas e diagnóstico | só se o servidor registrar | não | Análise | n/a |

    Dados criptografados em trânsito: **sim** (HTTPS). Usuário pode pedir exclusão: **sim**. Prestadores que processam
    dados em nome da Eneven (Mercado Pago, Stripe, ZeptoMail, Meta WhatsApp, Google Agenda) contam como **prestador de
    serviço**, não como "compartilhamento" na definição da Play; conferir a definição na hora de preencher.
- [ ] **D6. Ficha da loja principal:**
  - **Título:** "Eneven Agenda: Agendamentos".
  - **Descrição curta (≤80):** "Agenda online para salões e estúdios: link de agendamento, lembretes e avisos."
  - **Descrição completa (≤4000), rascunho:**
    > O Eneven Agenda organiza a agenda de salões de beleza, barbearias, estúdios e clínicas de estética.
    >
    > • Link de agendamento para seus clientes marcarem sozinhos, 24 horas por dia.
    > • Agenda do dia e da semana, por profissional, com confirmação, remarcação e cancelamento.
    > • Aviso no celular a cada novo agendamento, cancelamento ou remarcação.
    > • Lembretes automáticos para o cliente por WhatsApp e e-mail.
    > • Cadastro de clientes com histórico e ficha de anamnese opcional.
    > • Serviços com preço e duração, equipe com acesso próprio e comissões.
    > • Controle financeiro: entradas, despesas e comissões.
    > • Integração com o Google Agenda.
    >
    > Para usar o aplicativo é preciso ter uma conta Eneven Agenda.
    (Sem preço, sem "assinatura", sem "o melhor/nº 1", sem emoji em excesso: a Play recusa promessas e superlativos.)
  - **Ícone:** 512×512 PNG 32 bits, até 1 MB, sem transparência nas bordas cortadas (usar a versão de
    `calendar-v1-512.png` em fundo cheio; a Play aplica o arredondamento).
  - **Gráfico de destaque:** 1024×500 JPG/PNG sem transparência, com a logo e uma frase curta; nada importante nas
    bordas (a Play corta). Pode ser feito com o gerador de imagens a partir da marca.
  - **Capturas do celular:** 4 a 8, 1080×1920, da Tarefa A7. Tablet: opcional (sem elas o app continua instalável).
  - **Categoria:** Empresa (Business). **Tags:** agenda, agendamento, salão. **Site:** a landing. **E-mail:** o de C1.
- [ ] **D7. Países:** só Brasil (D6). **Dispositivos:** deixar o catálogo padrão.

---

## Fase E: Teste no aparelho (Ricardo; primeiro com o `.apk` do Drive, depois de novo pelo Teste interno da Play)

A lista vale duas vezes: com o APK (assinado pela chave de upload, Trilha G4) e com o app baixado pelo Teste interno
(assinado pela chave da Play). As duas assinaturas precisam estar no `assetlinks.json` para passar no E2.

Usar **dois aparelhos se possível**: um Android 13 ou mais novo com Chrome padrão, e um Samsung (que pode ter o Samsung
Internet como navegador padrão). Marcar cada item; o que falhar volta para a Fase A.

- [ ] **E1. Instalação.** APK: seguir a mensagem de G6 num celular que nunca teve o app. Play: link de aceite do Teste
  interno, **depois de desinstalar o APK** (D9-a). Conferir que o aviso de conflito aparece se tentar sem desinstalar
  (para saber descrever aos usuários).
- [ ] **E2. Tela cheia:** abre sem barra de endereço. Se aparecer a barra, ver a Seção 10 (diagnóstico).
- [ ] **E3. Splash e ícone:** ícone correto no lançador (sem corte), nome "Eneven Agenda" inteiro, splash com fundo branco
  e transição suave; tema escuro do Android também.
- [ ] **E4. Login:** e-mail e senha; login com Google (abre a tela do Google e volta logado); sair e entrar de novo;
  fechar o app pelo multitarefa e reabrir (continua logado).
- [ ] **E5. Cobrança escondida:** Configurações > Plano mostra só o aviso de D4; nenhum preço, Pix, boleto ou cartão em
  nenhuma tela; com o estabelecimento em atraso, a faixa não mostra "Ver plano e faturas".
- [ ] **E6. Notificações (Android 13+):** a faixa "Ativar notificações" aparece; tocar em Ativar mostra a pergunta do
  Android; aceitar; fazer um agendamento pela página pública em outro aparelho; o aviso chega **com o app fechado**, com o
  ícone pequeno correto (não um quadrado branco); tocar no aviso abre o app no painel. Repetir recusando a permissão: a
  faixa explica o caminho em Configurações do Android. Conferir "Dispositivos cadastrados".
- [ ] **E7. Links externos:** WhatsApp do cliente abre o WhatsApp; telefone abre o discador; e-mail abre o app de e-mail;
  link da página pública do salão abre em aba do Chrome por cima (com barra), e Voltar retorna ao app.
- [ ] **E8. Arquivos:** enviar logo/foto pela câmera e pela galeria; exportar a agenda (o download aparece na notificação
  do Android e abre).
- [ ] **E9. Navegação:** Voltar do Android dentro de diálogos e telas (Tarefa A8); puxar para atualizar; teclado não cobre
  o campo digitado no novo agendamento; girar a tela.
- [ ] **E10. Sem internet:** modo avião com o app aberto e ao abrir: aparece a página offline do site, não o dinossauro
  do Chrome; ao voltar a internet, recarrega.
- [ ] **E11. Links que não devem abrir o app (D2):** tocar no link do e-mail de cobrança → abre no Chrome com a cobrança
  visível; concluir um pagamento de teste (ou só abrir o checkout e voltar): a volta cai no Chrome. Tocar no link da
  página pública do salão num WhatsApp: abre no Chrome. Tocar num link `/painel/...` enviado no WhatsApp: abre no app.
- [ ] **E12. Atalhos:** toque longo no ícone mostra "Agenda de hoje" e "Novo agendamento" e os dois funcionam.
- [ ] **E13. Equipe:** entrar como recepção e como profissional: só vê o que o papel permite; Mais > Excluir conta
  aparece.
- [ ] **E14. Exclusão de conta** com uma conta descartável (nunca a de revisão): pede EXCLUIR e senha, apaga, volta ao
  login.
- [ ] **E15. Chrome desativado ou outro navegador padrão** (Samsung Internet, Firefox): o app abre (pode ser com barra, no
  modo de reserva), funciona e não oferece "Instalar app".
- [ ] **E16. Desempenho:** abrir a agenda da semana num aparelho simples; conferir que não trava (a latência de ~217 ms do
  servidor em Nuremberg aparece aqui; a migração para São Paulo melhora).

---

## Fase F: Lançamento

- [ ] **F1. Teste fechado** (se D1 = pessoal): criar a faixa "Teste fechado", lista de e-mails com **pelo menos 12
  testadores** (amigos, família, clientes de confiança; precisam de conta Google e Android), mandar o link de aceite e
  pedir que **instalem e mantenham inscritos 14 dias seguidos** (recrutar 15 a 20 para ter folga: quem sai da lista zera a
  contagem de quem falta). Pedir que abram o app alguns dias da semana: a Google pergunta, no pedido de produção, como foi o
  teste e o que mudou.
- [ ] **F2. Pedido de acesso à produção** depois dos 14 dias (Console > Painel). Responder o questionário com o que foi
  testado (Fase E) e o que foi corrigido. Análise de ~7 dias.
- [ ] **F3. Produção:** promover a mesma versão do teste fechado, só Brasil. Revisão de horas a dias. Se recusar, ler o
  motivo exato no e-mail e no Console (*Status da publicação*) e tratar pela Seção 10.
- [ ] **F4. Depois de publicado:** baixar pela loja num aparelho limpo e repetir E2, E5 e E6; colocar o link da Play na
  landing e na página "Mais" do site para quem usa Android (fora do app); atualizar o README, o `android/twa/README.md` e
  as notas do segundo cérebro (estado do app e pendências).

---

## 9. Manutenção (depois do lançamento)

- **Atualizar o site não exige nova versão do app.** Só gerar `.aab` novo quando mudar: ícone, nome, cores, escopo,
  atalhos, permissões, versão do Bubblewrap, ou quando a Play exigir API nova.
- **Nível de API exigido:** a Play sobe o `targetSdkVersion` exigido todo ano (o atual, 36, vale desde 31/08/2026; o
  próximo deve ser exigido por volta de 31/08/2027, **confirmar a data no Console**). Em julho de cada ano: atualizar o
  Bubblewrap, rodar o workflow com `version_code` novo, testar E2, E5 e E6 e enviar.
- **Cada envio:** subir `version_code`, enviar primeiro no Teste interno, depois promover.
- **Migração de servidor (São Paulo/Hostinger) ou troca de domínio:** copiar `ANDROID_APP_PACKAGE` e
  `ANDROID_APP_SHA256_FINGERPRINTS` para o servidor novo **antes** de apontar o DNS e conferir o `assetlinks.json` logo
  depois. Trocar o domínio do painel quebra o app até sair uma versão nova: evitar.
- **Chave de upload perdida ou vazada:** pedir redefinição em Console > Integridade do app (o Google troca em ~2 dias);
  atualizar o SHA-256 de upload na variável.
- **Monitorar:** Console > *Android vitals* (falhas do lançador são raras), avaliações da loja (responder em 1–2 dias),
  e-mails da Play sobre políticas (prazo para corrigir costuma ser curto).
- **Mudanças de política:** antes de pôr qualquer link de pagamento dentro do app, conferir a política de pagamentos da
  Play vigente para o Brasil.

## 10. Diagnóstico de problemas

| Sintoma | Causa provável | Como conferir e corrigir |
|---|---|---|
| App abre com barra de endereço | `assetlinks.json` com 404, impressão digital errada (usou só a de upload num app baixado da Play, ou o contrário), redirecionamento, cache do aparelho | Abrir o `assetlinks.json`; comparar com o SHA-256 da Play; com o aparelho no USB: `adb shell pm get-app-links br.com.eneven.agenda` (deve dizer `verified`) e `adb shell pm verify-app-links --re-verify br.com.eneven.agenda`; ou desinstalar e instalar de novo. |
| Aviso não chega | Permissão recusada; notificações do app desligadas no Android; `PUSH_ENABLED`/VAPID; inscrição antiga | Configurações do Android > Apps > Eneven Agenda > Notificações; Configurações > Notificações no painel (Dispositivos cadastrados); logs do `agenda-web`. |
| Ícone do aviso é um quadrado branco | `monochromeIconUrl` ausente ou PNG com fundo | Tarefa A2 e gerar nova versão. |
| Cobrança aparece no app | O app abriu sem `origem=app` e sem referrer (ex.: atalho antigo) | Conferir `html[data-app]` pelo `chrome://inspect` do computador; atalhos levam `origem=app`. |
| Link de cobrança abre no app | Escopo ainda `/` ou o Chrome repassou o redirecionamento | Conferir `pathPrefix` no `AndroidManifest.xml` gerado; plano B da Tarefa A4. |
| Login com Google falha | App em modo WebView | `fallbackType` precisa ser `customtabs`. |
| Play recusa por "funcionalidade mínima"/"site empacotado" | Revisor achou que é só um site | Responder destacando notificações, atalhos, tela cheia, uso offline e conta com dados; capturas reais das telas do app. |
| Play recusa por "pagamentos" | Texto ou botão que leva a pagar fora | Procurar no app (modo `?origem=app`) qualquer menção a preço, plano, site de pagamento; Tarefa A6. |
| Play recusa por "acesso ao app" | Conta de revisão sem acesso, teste expirado | Fase D, D4. |
| Play recusa por "exclusão de conta" | URL fora do ar ou sem instruções | `/excluir-conta` 200 e com o passo a passo. |
| "App não instalado" ao instalar pela Play | O APK do Drive (chave de upload) ainda está no celular | Desinstalar o APK e instalar pela Play (D9-a). Nada se perde. |
| Celular recusa instalar o APK | Fonte desconhecida bloqueada, Play Protect, desenvolvedor ou pacote não verificado | Mensagem de G6 (passos 3 e 4); conferir G1; Android abaixo de 7 não instala (minSdk 24). |
| APK abre com barra, mas o da Play não (ou o contrário) | Só uma das duas impressões digitais no `assetlinks.json` | Deixar as duas na variável, separadas por vírgula. |
| `version code` recusado | Número repetido | Subir `version_code` no workflow. |

## 11. O que ainda não está confirmado (conferir na hora, não presumir)

- Número de testadores e dias do teste fechado (12 por 14 dias segundo fontes de 19/11/2026; conferir na página oficial).
- Valor da taxa (US$ 25) e regras de verificação de identidade e de aparelho (conferir na tela de cadastro).
- Data do próximo nível de API exigido (provável 31/08/2027).
- Se o Bubblewrap 1.28.1 roda `update`/`build` sem nenhuma pergunta no GitHub Actions (plano B na Tarefa B1).
- Se o Chrome entrega ao app o redirecionamento `/ir_assinatura → /painel/...` (teste E11; plano B na Tarefa A4).
- Comportamento do Samsung Internet como navegador padrão (teste E15).
- Caminho exato e prazos da verificação de desenvolvedor para APK fora da loja no Brasil (G1).
- Classificação final do IARC e aceitação das respostas de saúde/finanças (D8) pela revisão.

## 12. Ordem resumida e quem faz

1. Ricardo decide D1–D8 (este documento).
2. Claude: Fase A (A1–A7), PR, CI verde. Ricardo aprova merge e deploy. Conferir ícone e `/ir_assinatura` em produção.
3. Claude: Fase B (workflow). Em paralelo, Ricardo: C1 (conta; pode levar dias), C2, C3.
4. Ricardo: C4 (secrets) → roda o workflow → baixa o `.aab` e o `.apk`.
5. **Trilha APK (rápida):** G1 (verificação) → G2 (variáveis com a chave de upload) → G4 (teste no seu celular) →
   G5–G6 (Drive para as pessoas de confiança). A partir daqui o app já está em uso.
6. **Trilha Play (lenta, em paralelo):** D1, D2 (Teste interno) → D3 (acrescentar a impressão digital da Play) → D4–D7.
7. Ricardo: Fase E de novo com o app da Play. Falhas voltam para a Fase A (nova versão com `version_code` maior).
8. F1 (14 dias; as pessoas do APK podem ser testadores) → F2 (~7 dias) → F3 → G8 (passagem do APK para a Play) → F4 → G9.
