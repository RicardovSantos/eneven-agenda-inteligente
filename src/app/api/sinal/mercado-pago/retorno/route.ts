import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { sessionCookieOptions } from "@/server/auth/cookie";
import { MP_DEPOSIT_STATE_COOKIE, MP_DEPOSIT_VERIFIER_COOKIE } from "@/server/auth/cookie-names";
import { publicBaseUrl } from "@/server/auth/google";
import { canAccessTenantPanel, getCurrentSession } from "@/server/auth/guard";
import { safeEqual } from "@/server/auth/signed-cookie";
import { saveDepositAccount } from "@/server/deposit/accounts";
import { MP_DEPOSIT_CALLBACK_PATH, depositFeatureEnabled, mercadoPagoOAuthConfig } from "@/server/deposit/config";
import { exchangeCode, fetchAccountProfile } from "@/server/deposit/mercado-pago-oauth";

export const dynamic = "force-dynamic";

const BACK = "/painel/configuracoes/sinal";

/** Volta do Mercado Pago: confere state e PKCE, troca o código pelos tokens e guarda a conta (tokens cifrados). */
export async function GET(request: NextRequest) {
  let base: string | null = null;
  let flag = "erro";
  try {
    base = publicBaseUrl(request.nextUrl.origin);
    flag = await handle(request, base);
  } catch (error) {
    console.error("Falha ao conectar o Mercado Pago do sinal", error instanceof Error ? error.message : error);
  }
  const target = `${BACK}?mp=${flag}`;
  const response = base ? NextResponse.redirect(`${base}${target}`) : new NextResponse(null, { status: 307, headers: { Location: target } });
  for (const name of [MP_DEPOSIT_STATE_COOKIE, MP_DEPOSIT_VERIFIER_COOKIE]) response.cookies.set(name, "", sessionCookieOptions(0));
  return response;
}

async function handle(request: NextRequest, base: string): Promise<string> {
  const session = await getCurrentSession();
  if (!canAccessTenantPanel(session) || session.role !== "owner" || session.support) return "sem_acesso";
  const config = mercadoPagoOAuthConfig();
  if (!depositFeatureEnabled() || !config) return "erro";
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return "cancelado";
  const code = params.get("code");
  const state = params.get("state");
  const savedState = request.cookies.get(MP_DEPOSIT_STATE_COOKIE)?.value;
  const codeVerifier = request.cookies.get(MP_DEPOSIT_VERIFIER_COOKIE)?.value;
  if (!code || !state || !savedState || !codeVerifier || !safeEqual(state, savedState)) return "erro";

  const tokens = await exchangeCode(config, { code, redirectUri: `${base}${MP_DEPOSIT_CALLBACK_PATH}`, codeVerifier });
  const profile = await fetchAccountProfile(tokens.accessToken);
  // O perfil precisa ser da mesma conta que autorizou (proteção contra resposta trocada).
  if (profile.id !== tokens.userId) return "erro";
  await saveDepositAccount(await getDb(), { tenantId: session.tenantId, userId: session.userId, tokens, email: profile.email, nickname: profile.nickname });
  return "conectado";
}
