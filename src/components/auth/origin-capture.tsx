"use client";

import { useEffect } from "react";
import { ORIGIN_COOKIE, originFromSearch, serializeOrigin } from "@/lib/signup-origin";

/**
 * Guarda a origem da visita (UTMs e identificador de clique do anúncio) num cookie de sessão,
 * para o servidor gravá-la quando a conta for criada. Cookie e não campo do formulário porque o
 * cadastro com o Google sai do site e volta, e o cookie sobrevive a essa ida e volta. Some ao
 * fechar o navegador. Sem origem na URL, não mexe no cookie que já existe.
 */
export function OriginCapture() {
  useEffect(() => {
    const origin = originFromSearch(window.location.search);
    if (!origin) return;
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ORIGIN_COOKIE}=${serializeOrigin(origin)}; Path=/; SameSite=Lax${secure}`;
  }, []);
  return null;
}
