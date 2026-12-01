import { generateCodeVerifier, generateState } from "arctic";
import { NextResponse, type NextRequest } from "next/server";
import { sessionCookieOptions } from "@/server/auth/cookie";
import { MP_DEPOSIT_STATE_COOKIE, MP_DEPOSIT_VERIFIER_COOKIE } from "@/server/auth/cookie-names";
import { OAUTH_COOKIE_MAX_AGE_SECONDS, publicBaseUrl } from "@/server/auth/google";
import { canAccessTenantPanel, getCurrentSession } from "@/server/auth/guard";
import { MP_DEPOSIT_CALLBACK_PATH, depositFeatureEnabled, mercadoPagoOAuthConfig } from "@/server/deposit/config";
import { authorizationUrl } from "@/server/deposit/mercado-pago-oauth";

export const dynamic = "force-dynamic";

const BACK = "/painel/configuracoes/sinal";

/**
 * Início da conexão da conta do Mercado Pago que recebe o sinal. Só o proprietário, fora do modo suporte (é
 * dado de recebimento) e com o recurso ligado. State e verificador PKCE ficam em cookies de 10 min.
 */
export async function GET(request: NextRequest) {
  const base = publicBaseUrl(request.nextUrl.origin);
  const back = (flag?: string) => NextResponse.redirect(`${base}${BACK}${flag ? `?mp=${flag}` : ""}`);
  const session = await getCurrentSession();
  if (!canAccessTenantPanel(session)) return NextResponse.redirect(`${base}/entrar`);
  if (session.role !== "owner" || session.support) return back("sem_acesso");
  const config = mercadoPagoOAuthConfig();
  if (!depositFeatureEnabled() || !config) return back();

  const state = generateState();
  const codeVerifier = generateCodeVerifier();
  const url = authorizationUrl(config, { redirectUri: `${base}${MP_DEPOSIT_CALLBACK_PATH}`, state, codeVerifier });
  const response = NextResponse.redirect(url);
  const options = sessionCookieOptions(OAUTH_COOKIE_MAX_AGE_SECONDS);
  response.cookies.set(MP_DEPOSIT_STATE_COOKIE, state, options);
  response.cookies.set(MP_DEPOSIT_VERIFIER_COOKIE, codeVerifier, options);
  return response;
}
