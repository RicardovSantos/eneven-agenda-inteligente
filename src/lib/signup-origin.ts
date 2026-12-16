/**
 * Origem do cadastro: de onde veio quem criou a conta (anúncio do Google, da Meta, link
 * direto). A landing leva esses dados na URL de `/cadastro`; a tela de cadastro os guarda num
 * cookie de sessão e o servidor os grava no estabelecimento quando a conta é criada.
 *
 * Tudo que chega do navegador é tratado como texto não confiável: só as chaves conhecidas
 * passam, cada valor é limpo e cortado. O cookie é legível pelo script, então nunca vale como
 * prova de nada, só como pista de marketing.
 */

export const ORIGIN_COOKIE = "eneven_origem";

const MAX_LENGTH = 200;

const CLICK_KINDS = ["gclid", "gbraid", "wbraid", "fbclid"] as const;
export type ClickKind = (typeof CLICK_KINDS)[number];

export type SignupOrigin = {
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
  /** Tipo do identificador de clique do anúncio (Google: gclid, gbraid, wbraid; Meta: fbclid). */
  clickKind?: ClickKind;
  clickId?: string;
};

// Remove caracteres de controle e corta; vazio vira `undefined`.
function clean(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_LENGTH);
  return text || undefined;
}

const isClickKind = (value: unknown): value is ClickKind =>
  typeof value === "string" && (CLICK_KINDS as readonly string[]).includes(value);

/** Aceita qualquer coisa e devolve só o que é origem válida; `null` se não sobrou nada. */
export function sanitizeOrigin(raw: unknown): SignupOrigin | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const origin: SignupOrigin = {};
  const fields = ["source", "medium", "campaign", "term", "content"] as const;
  for (const key of fields) {
    const value = clean(data[key]);
    if (value) origin[key] = value;
  }
  const clickId = clean(data.clickId);
  if (clickId && isClickKind(data.clickKind)) {
    origin.clickKind = data.clickKind;
    origin.clickId = clickId;
  }
  return Object.keys(origin).length ? origin : null;
}

/** Lê a origem da query string de `/cadastro` (`?utm_source=...&gclid=...`). */
export function originFromSearch(search: string): SignupOrigin | null {
  const params = new URLSearchParams(search);
  const click = CLICK_KINDS.find((kind) => clean(params.get(kind)));
  return sanitizeOrigin({
    source: params.get("utm_source"),
    medium: params.get("utm_medium"),
    campaign: params.get("utm_campaign"),
    term: params.get("utm_term"),
    content: params.get("utm_content"),
    clickKind: click,
    clickId: click ? params.get(click) : undefined,
  });
}

export const serializeOrigin = (origin: SignupOrigin): string =>
  encodeURIComponent(JSON.stringify(origin));

/** Valor do cookie de volta para origem; qualquer defeito vira `null`. */
export function parseOrigin(cookieValue: string | undefined): SignupOrigin | null {
  if (!cookieValue) return null;
  try {
    return sanitizeOrigin(JSON.parse(decodeURIComponent(cookieValue)));
  } catch {
    return null;
  }
}

/** Texto curto para o painel da plataforma, por exemplo "google, cpc, agenda_search_dez26". */
export function describeOrigin(origin: SignupOrigin | null | undefined): string | null {
  if (!origin) return null;
  const parts = [origin.source, origin.medium, origin.campaign, origin.term].filter(Boolean);
  if (origin.clickKind) parts.push(`com ${origin.clickKind}`);
  return parts.length ? parts.join(", ") : null;
}
