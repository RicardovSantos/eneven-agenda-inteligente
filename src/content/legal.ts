/**
 * Textos de /termos e /privacidade.
 *
 * Transcritos de `docs/legal/termos-e-privacidade.md` (o rascunho para revisão
 * jurídica), sem a nota do editor. A partir daqui este arquivo é a versão que
 * vai ao ar; mudou o texto, mude a data em `LEGAL_LAST_UPDATED`.
 *
 * Os campos que o rascunho deixava entre colchetes vêm de variáveis de
 * ambiente (`LEGAL_OWNER_NAME`, `LEGAL_OWNER_DOC`, `LEGAL_CONTACT_EMAIL`) ou
 * dos padrões abaixo. Dentro dos textos, `**assim**` marca destaque.
 */

/** Data da última atualização dos textos (AAAA-MM-DD). */
export const LEGAL_LAST_UPDATED = "2026-12-16";

const DEFAULT_OWNER_NAME = "Ricardo Santos";
const DEFAULT_CONTACT_EMAIL = "eneventech@gmail.com";

export type LegalContext = {
  /** Responsável pela plataforma (controlador dos dados das contas e DPO). */
  ownerName: string;
  /** CPF ou CNPJ do responsável; vazio = omitido do texto. */
  ownerDoc: string;
  contactEmail: string;
};

export type LegalBlock = { type: "p"; text: string } | { type: "ul"; items: string[] };

export type LegalSection = { heading: string; blocks: LegalBlock[] };

export type LegalDocument = {
  title: string;
  /** Texto antes da primeira seção. */
  intro: LegalBlock[];
  sections: LegalSection[];
};

/** Lê as variáveis `LEGAL_*`; vazias ou só com espaços caem no padrão (o documento, em vazio). */
export function getLegalContext(
  env: Record<string, string | undefined> = process.env,
): LegalContext {
  const pick = (name: string, fallback: string) => env[name]?.trim() || fallback;
  return {
    ownerName: pick("LEGAL_OWNER_NAME", DEFAULT_OWNER_NAME),
    ownerDoc: pick("LEGAL_OWNER_DOC", ""),
    contactEmail: pick("LEGAL_CONTACT_EMAIL", DEFAULT_CONTACT_EMAIL),
  };
}

/** "2026-10-24" vira "24/10/2026". */
export function formatLegalDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

const p = (text: string): LegalBlock => ({ type: "p", text });
const ul = (...items: string[]): LegalBlock => ({ type: "ul", items });

export function buildTermsDocument({ ownerName, ownerDoc, contactEmail }: LegalContext): LegalDocument {
  const responsible = ownerDoc ? `${ownerName} (${ownerDoc})` : ownerName;

  return {
    title: "Termos de uso",
    intro: [],
    sections: [
      {
        heading: "1. Quem somos",
        blocks: [
          p(
            `A Eneven Agendamentos Inteligentes ("Eneven Agenda", "plataforma") é um serviço on-line de agenda e agendamento oferecido pela Eneven Tech, sob responsabilidade de ${responsible}, contato ${contactEmail}.`,
          ),
        ],
      },
      {
        heading: "2. O que a plataforma faz",
        blocks: [
          p(
            "A plataforma permite que estabelecimentos (salões, estúdios, clínicas de estética e similares) organizem sua agenda e recebam agendamentos de clientes por um link próprio. A plataforma é uma ferramenta: os serviços agendados são prestados exclusivamente pelo estabelecimento, que é o único responsável por eles, por seus preços, horários, atendimento e cancelamentos.",
          ),
        ],
      },
      {
        heading: "3. Conta do estabelecimento",
        blocks: [
          ul(
            "Para usar o painel é preciso criar uma conta com dados verdadeiros. Você é responsável pelo sigilo da sua senha e por tudo o que for feito na sua conta, inclusive por usuários que você convidar.",
            "Você pode entrar com e-mail e senha ou com a sua conta Google.",
            "Podemos suspender contas usadas para fraude, spam, conteúdo ilegal ou que violem estes termos.",
          ),
        ],
      },
      {
        heading: "4. Teste grátis, planos e pagamento",
        blocks: [
          ul(
            "Novas contas têm 30 dias de teste grátis, sem cartão de crédito.",
            "Após o teste, o uso continua mediante assinatura de um dos planos exibidos no painel. Preços, limites (como número de profissionais e franquia de mensagens) e condições aparecem no momento da assinatura.",
            "A assinatura é mensal e renovada automaticamente até ser cancelada. O cancelamento pode ser feito a qualquer momento pelo painel e vale ao fim do período já pago; não há reembolso proporcional de mês em curso, salvo quando exigido por lei.",
            "Sem pagamento após o vencimento, a conta pode passar para o modo somente leitura, sem receber novos agendamentos, até a regularização.",
          ),
        ],
      },
      {
        heading: "5. Mensagens de lembrete",
        blocks: [
          p(
            "A plataforma pode enviar, em nome do estabelecimento, mensagens transacionais (confirmação, lembrete, remarcação e cancelamento) por WhatsApp, usando a API oficial do WhatsApp, e por e-mail, aos clientes que agendarem. O estabelecimento se compromete a usar esse recurso apenas para comunicações relacionadas aos agendamentos, nunca para propaganda.",
          ),
        ],
      },
      {
        heading: "6. Uso permitido",
        blocks: [
          p(
            "É proibido: usar a plataforma para atividades ilegais; cadastrar dados de terceiros sem base legal; tentar acessar dados de outros estabelecimentos; sobrecarregar, copiar ou fazer engenharia reversa do sistema; revender o acesso sem autorização.",
          ),
        ],
      },
      {
        heading: "7. Disponibilidade",
        blocks: [
          p(
            "Trabalhamos para manter a plataforma no ar o tempo todo, com backups diários, mas não garantimos funcionamento ininterrupto. Manutenções programadas serão avisadas com antecedência sempre que possível.",
          ),
        ],
      },
      {
        heading: "8. Dados e propriedade",
        blocks: [
          p(
            "Os dados cadastrados pelo estabelecimento (clientes, serviços, agenda) pertencem ao estabelecimento. Ao cancelar, você pode exportá-los pelo painel; após 90 dias do encerramento eles são excluídos ou anonimizados. O software, a marca e o design da plataforma pertencem à Eneven Tech.",
          ),
        ],
      },
      {
        heading: "9. Responsabilidade",
        blocks: [
          p(
            "A plataforma não se responsabiliza por perdas decorrentes de serviços prestados pelo estabelecimento, de faltas de clientes, de informações incorretas cadastradas pelo usuário, nem de indisponibilidade de serviços de terceiros (como WhatsApp, Google ou provedores de pagamento). Nossa responsabilidade total fica limitada ao valor pago pelo estabelecimento nos últimos 3 meses.",
          ),
        ],
      },
      {
        heading: "10. Alterações",
        blocks: [
          p(
            "Podemos atualizar estes termos. Mudanças relevantes serão avisadas no painel ou por e-mail com pelo menos 15 dias de antecedência.",
          ),
        ],
      },
      {
        heading: "11. Lei e foro",
        blocks: [
          p(
            "Estes termos seguem a legislação brasileira, inclusive o Código de Defesa do Consumidor quando aplicável. Fica eleito o foro do domicílio do consumidor ou, nos demais casos, o da comarca de São Paulo/SP.",
          ),
        ],
      },
    ],
  };
}

export function buildPrivacyDocument({ ownerName, contactEmail }: LegalContext): LegalDocument {
  return {
    title: "Política de privacidade",
    intro: [
      p(
        "Esta política explica como tratamos dados pessoais, em conformidade com a Lei Geral de Proteção de Dados (Lei 13.709/2018 — LGPD).",
      ),
    ],
    sections: [
      {
        heading: "1. Papéis",
        blocks: [
          ul(
            "**Dados das contas dos estabelecimentos** (dono, recepção, profissionais): a Eneven Tech é a **controladora**.",
            "**Dados dos clientes que agendam** (nome, WhatsApp, e-mail, histórico de agendamentos): o **estabelecimento é o controlador**, e a Eneven Tech atua como **operadora**, tratando esses dados apenas para prestar o serviço de agenda, conforme as instruções do estabelecimento.",
          ),
        ],
      },
      {
        heading: "2. Dados que coletamos",
        blocks: [
          ul(
            "**Conta do estabelecimento:** nome, e-mail, WhatsApp, nome do estabelecimento, senha (guardada apenas em forma criptografada irreversível) ou identificador da conta Google, foto do perfil Google (quando usado o login com Google), dados de uso do painel e registros técnicos (endereço IP, data e hora de acesso).",
            "**Clientes que agendam:** nome, WhatsApp, e-mail (opcional), aniversário (dia e mês, opcional), serviços agendados, datas, horários, status de comparecimento e observações registradas pelo estabelecimento. Se o estabelecimento ligar a **ficha de anamnese** (opcional, desligada por padrão), também as informações de saúde que ele escolher perguntar (por exemplo alergias e medicamentos), que são **dados pessoais sensíveis**: o estabelecimento define as perguntas, inclusive por serviço, e o cliente pode preenchê-las ao agendar pela página pública, marcando a autorização para o registro (quando o serviço não exige a ficha, ele pode pular e preencher no local). O estabelecimento guarda essas respostas para o atendimento e acessa apenas quem trabalha nele; a Eneven Tech apenas guarda esses dados de forma isolada por estabelecimento.",
            "**Origem do cadastro:** se você chegou por um anúncio ou por um link com marcação de campanha, guardamos de onde veio (por exemplo, Google ou Meta, o nome da campanha e o identificador do clique no anúncio). Essa informação fica ligada ao estabelecimento criado e serve apenas para medir o resultado da nossa divulgação.",
            "**Pagamentos:** processados pelo Mercado Pago; não armazenamos números de cartão.",
          ),
        ],
      },
      {
        heading: "3. Para que usamos",
        blocks: [
          ul(
            "Criar e manter as contas, autenticar o acesso e prestar o serviço de agenda (execução de contrato).",
            "Enviar confirmações, lembretes e avisos de remarcação ou cancelamento dos agendamentos (execução de contrato e legítimo interesse do estabelecimento e do cliente).",
            "Enviar e-mails de conta, como confirmação de e-mail, recuperação de senha e avisos de cobrança (execução de contrato).",
            "Segurança, prevenção a fraudes e cumprimento de obrigações legais (legítimo interesse e obrigação legal).",
            "Medir quais anúncios e links trazem cadastros, para decidir onde investir na divulgação do Eneven Agenda (legítimo interesse).",
            "Não vendemos dados pessoais e não usamos os dados dos clientes dos estabelecimentos para publicidade.",
          ),
        ],
      },
      {
        heading: "4. Compartilhamento",
        blocks: [
          p(
            "Compartilhamos dados apenas com fornecedores necessários ao serviço: hospedagem (servidor próprio em provedor de nuvem), envio de e-mails (ZeptoMail/Zoho), envio de mensagens (WhatsApp Business Platform da Meta), login (Google, quando escolhido), pagamentos (Mercado Pago) e, se você ativar a integração com o Google Agenda, o Google (enviamos o nome do cliente, os serviços, o profissional, o valor e o horário dos agendamentos para uma agenda criada pelo Eneven Agenda na sua conta; telefone e observações não são enviados, e você desconecta quando quiser em Integrações) e, se o estabelecimento exigir sinal no agendamento, o Mercado Pago da conta do próprio estabelecimento (que recebe o pagamento do sinal e o e-mail do cliente, quando informado; a Eneven não recebe esse dinheiro nem guarda dados de cartão). Esses fornecedores podem tratar dados fora do Brasil, com as salvaguardas previstas na LGPD.",
          ),
        ],
      },
      {
        heading: "5. Por quanto tempo guardamos",
        blocks: [
          ul(
            "Enquanto a conta estiver ativa.",
            "Após o encerramento, por até 90 dias para permitir reativação e exportação; depois, os dados são excluídos ou anonimizados, exceto o que a lei obrigar a manter (por exemplo, registros de acesso por 6 meses, conforme o Marco Civil da Internet, e dados fiscais pelo prazo legal).",
            "Se você excluir a conta pelo painel (Configurações > Excluir conta), os dados são apagados na hora, sem esperar os 90 dias. Veja /excluir-conta.",
          ),
        ],
      },
      {
        heading: "6. Segurança",
        blocks: [
          p(
            "Usamos conexão criptografada (HTTPS), senhas com criptografia forte, separação de dados por estabelecimento, controle de acesso por perfil e backups diários.",
          ),
        ],
      },
      {
        heading: "7. Seus direitos",
        blocks: [
          p(
            `Você pode pedir confirmação de tratamento, acesso, correção, anonimização, portabilidade, exclusão e informações sobre compartilhamento, além de revogar consentimentos. Clientes de um estabelecimento devem, preferencialmente, falar com o próprio estabelecimento; também podem escrever para ${contactEmail}, que encaminharemos o pedido.`,
          ),
        ],
      },
      {
        heading: "8. Cookies",
        blocks: [
          p(
            "No painel e nas páginas de agendamento usamos apenas cookies essenciais: o de sessão (para manter você conectado) e cookies temporários de segurança do login com Google.",
          ),
          p(
            "Na tela de criar conta, se você chegou por um anúncio ou por um link de campanha, guardamos a origem da visita num cookie temporário. Ele vale só até você fechar o navegador e é apagado quando a conta é criada. Não é usado para publicidade nem enviado a terceiros; o que fica gravado é a origem descrita na seção 2.",
          ),
          p(
            "Na página de divulgação (agendamento.eneven.com.br) usamos também o Pixel da Meta, que registra a visita e o clique para criar conta e usa cookies para medir o resultado dos nossos anúncios. A Meta pode tratar esses dados fora do Brasil e relacioná-los à sua conta nos serviços dela. Você pode recusar no aviso da própria página ou em \"Preferências de cookies\", no rodapé.",
          ),
        ],
      },
      {
        heading: "9. Contato",
        blocks: [p(`Encarregado de dados (DPO): ${ownerName} — ${contactEmail}.`)],
      },
      {
        heading: "10. Alterações",
        blocks: [
          p(
            "Esta política pode ser atualizada; a versão vigente fica sempre nesta página, com a data da última atualização.",
          ),
        ],
      },
    ],
  };
}


/**
 * Página pública `/excluir-conta`: o caminho de exclusão fora do app, exigido pela Google Play
 * (link da política de exclusão de conta no Play Console). Cita o nome do app e do desenvolvedor.
 */
export function buildAccountDeletionDocument({ ownerName, contactEmail }: LegalContext): LegalDocument {
  return {
    title: "Excluir conta e dados — Eneven Agenda",
    intro: [
      p(
        `Esta página explica como excluir a sua conta no Eneven Agenda (Eneven Agendamentos Inteligentes), da Eneven Tech, sob responsabilidade de ${ownerName}, e o que acontece com os seus dados.`,
      ),
    ],
    sections: [
      {
        heading: "1. Como excluir pelo aplicativo ou pelo site",
        blocks: [
          ul(
            "Entre na sua conta.",
            "Proprietário: abra **Configurações** e toque em **Excluir conta**. Recepção e profissionais: abra **Mais** e toque em **Excluir conta**.",
            "Digite EXCLUIR e, se a sua conta tem senha, a senha atual. Confirme.",
          ),
          p("A exclusão é imediata e não pode ser desfeita."),
        ],
      },
      {
        heading: "2. Se você não consegue entrar",
        blocks: [
          p(
            `Escreva para ${contactEmail}, do e-mail cadastrado, com o assunto "Excluir conta" e o nome do estabelecimento. Confirmamos que o pedido veio de você e excluímos em até 15 dias.`,
          ),
        ],
      },
      {
        heading: "3. O que é apagado",
        blocks: [
          p("**Proprietário:** o estabelecimento inteiro e todos os dados ligados a ele."),
          ul(
            "Seu cadastro (nome, e-mail, senha e login com o Google).",
            "Clientes, agendamentos, serviços, profissionais, fotos, logo, página de agendamento e configurações.",
            "As contas de acesso da equipe que só existiam nesse estabelecimento.",
            "Notificações do aparelho e registros de envio de avisos.",
            "A assinatura de cartão é cancelada para não haver novas cobranças.",
          ),
          p(
            "**Recepção e profissionais:** apenas a sua conta de acesso. O estabelecimento e os dados dele continuam existindo; o seu nome na equipe e os agendamentos já feitos ficam com o estabelecimento, sem ligação com uma conta.",
          ),
        ],
      },
      {
        heading: "4. O que pode ser mantido",
        blocks: [
          ul(
            "Registros de acesso, por 6 meses, conforme o Marco Civil da Internet.",
            "Dados de pagamento que Mercado Pago e Stripe guardam por obrigação legal; eles seguem as políticas desses provedores.",
            "Cópias de segurança, que são substituídas pelo ciclo normal de backups.",
          ),
        ],
      },
      {
        heading: "5. Antes de excluir",
        blocks: [
          p("Baixe uma cópia dos dados em **Configurações > Seus dados**. Depois da exclusão não conseguimos recuperar nada."),
        ],
      },
    ],
  };
}
