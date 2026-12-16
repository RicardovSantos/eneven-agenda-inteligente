import { cookies } from "next/headers";
import { ORIGIN_COOKIE, parseOrigin, type SignupOrigin } from "@/lib/signup-origin";

/**
 * Origem guardada pela tela de cadastro, ou `null`. Nunca lança: a origem é um dado de
 * marketing e não pode impedir ninguém de criar a conta.
 */
export async function readSignupOrigin(): Promise<SignupOrigin | null> {
  try {
    return parseOrigin((await cookies()).get(ORIGIN_COOKIE)?.value);
  } catch {
    return null;
  }
}

/** Apaga o cookie depois do cadastro, para uma conta nova não herdar a origem da anterior. */
export async function clearSignupOrigin(): Promise<void> {
  try {
    (await cookies()).set(ORIGIN_COOKIE, "", { path: "/", maxAge: 0 });
  } catch {
    /* sem cookie para apagar: nada a fazer */
  }
}
