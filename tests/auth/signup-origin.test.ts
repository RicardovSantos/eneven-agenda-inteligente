import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tenants } from "@/db/schema";
import type { Db } from "@/db/types";
import {
  ORIGIN_COOKIE,
  describeOrigin,
  originFromSearch,
  parseOrigin,
  sanitizeOrigin,
  serializeOrigin,
} from "@/lib/signup-origin";
import { signPendingProfile, type GoogleProfile } from "@/server/auth/google";
import { signup } from "@/server/auth/signup";
import { getPlatformTenant } from "@/server/platform/tenants";
import { createTestDb } from "../helpers/test-db";

// --- dublês do ambiente Next ---
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  jar: new Map<string, string>(),
}));

vi.mock("@/db/client", () => ({ getDb: async () => state.db }));
vi.mock("@/server/email/send", () => ({ sendEmail: vi.fn(async () => {}) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.has(name) ? { value: state.jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      if (value === "") state.jar.delete(name);
      else state.jar.set(name, value);
    },
  }),
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.7" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock("next/server", () => ({ after: (job: () => unknown) => void Promise.resolve().then(job) }));

const GOOGLE_SEARCH =
  "?utm_source=google&utm_medium=cpc&utm_campaign=agenda_search_dez26&utm_content=hero&gclid=TESTE123";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const redirectOf = async (promise: Promise<unknown>) =>
  ((await promise.then(() => null, (e: unknown) => e as Error)) as Error | null)?.message ?? null;

describe("origem do cadastro: leitura e limpeza", () => {
  it("lê UTMs e o identificador de clique da URL do cadastro", () => {
    expect(originFromSearch(GOOGLE_SEARCH)).toEqual({
      source: "google",
      medium: "cpc",
      campaign: "agenda_search_dez26",
      content: "hero",
      clickKind: "gclid",
      clickId: "TESTE123",
    });
  });

  it("URL sem origem não gera nada", () => {
    expect(originFromSearch("")).toBeNull();
    expect(originFromSearch("?foo=bar&ref=x")).toBeNull();
  });

  it("guarda só o primeiro identificador de clique (gclid antes de fbclid)", () => {
    expect(originFromSearch("?fbclid=meta1&gclid=goog1")).toMatchObject({
      clickKind: "gclid",
      clickId: "goog1",
    });
    expect(originFromSearch("?fbclid=meta1")).toMatchObject({ clickKind: "fbclid", clickId: "meta1" });
  });

  it("corta valores longos e tira caracteres de controle", () => {
    const origin = sanitizeOrigin({ source: `${"a".repeat(500)}\u0000\n`, campaign: "  x\u0007y  " });
    expect(origin?.source).toHaveLength(200);
    expect(origin?.campaign).toBe("xy");
  });

  it("ignora chaves desconhecidas e tipos errados", () => {
    expect(sanitizeOrigin({ source: 42, isAdmin: true, __proto__: { a: 1 } })).toBeNull();
    expect(sanitizeOrigin("texto")).toBeNull();
    expect(sanitizeOrigin(null)).toBeNull();
    // identificador de clique sem tipo válido não é guardado
    expect(sanitizeOrigin({ source: "g", clickKind: "outro", clickId: "1" })).toEqual({ source: "g" });
  });

  it("cookie adulterado vira null, cookie bom volta igual", () => {
    expect(parseOrigin(undefined)).toBeNull();
    expect(parseOrigin("%%%")).toBeNull();
    expect(parseOrigin(encodeURIComponent("{nao json"))).toBeNull();
    const origin = originFromSearch(GOOGLE_SEARCH)!;
    expect(parseOrigin(serializeOrigin(origin))).toEqual(origin);
  });

  it("descreve a origem para o painel da plataforma", () => {
    expect(describeOrigin(originFromSearch(GOOGLE_SEARCH))).toBe(
      "google, cpc, agenda_search_dez26, com gclid",
    );
    expect(describeOrigin(null)).toBeNull();
    expect(describeOrigin({})).toBeNull();
  });
});

describe("origem do cadastro: gravação", () => {
  let db: Db;
  let actions: typeof import("@/app/(auth)/actions");
  let googleActions: typeof import("@/app/(auth)/google-actions");

  const signupForm = {
    businessName: "Studio Origem",
    ownerName: "Ori Gem",
    whatsapp: "11999999999",
    email: "ori@gem.com",
    password: "senha-forte-1",
  };
  const profile: GoogleProfile = {
    sub: "google-sub-origem",
    email: "bia@gmail.com",
    emailVerified: true,
    name: "Bia Lima",
    picture: null,
  };
  const tenantRow = async (name: string) =>
    (await db.select().from(tenants).where(eq(tenants.name, name)))[0];

  beforeEach(async () => {
    vi.stubEnv("SESSION_SECRET", "segredo-de-teste-segredo-de-teste-1234");
    vi.resetModules();
    state.jar = new Map();
    db = await createTestDb();
    state.db = db;
    actions = await import("@/app/(auth)/actions");
    googleActions = await import("@/app/(auth)/google-actions");
  });

  it("cadastro com senha grava a origem do cookie e apaga o cookie", async () => {
    state.jar.set(ORIGIN_COOKIE, serializeOrigin(originFromSearch(GOOGLE_SEARCH)!));
    expect(await redirectOf(actions.signupAction({}, form(signupForm)))).toBe("NEXT_REDIRECT:/painel");

    expect((await tenantRow("Studio Origem")).signupOrigin).toEqual({
      source: "google",
      medium: "cpc",
      campaign: "agenda_search_dez26",
      content: "hero",
      clickKind: "gclid",
      clickId: "TESTE123",
    });
    expect(state.jar.has(ORIGIN_COOKIE)).toBe(false);
  });

  it("cadastro sem cookie de origem funciona e deixa a origem nula", async () => {
    expect(await redirectOf(actions.signupAction({}, form(signupForm)))).toBe("NEXT_REDIRECT:/painel");
    expect((await tenantRow("Studio Origem")).signupOrigin).toBeNull();
  });

  it("cookie lixo não impede o cadastro", async () => {
    state.jar.set(ORIGIN_COOKIE, "%E0%A4%A");
    expect(await redirectOf(actions.signupAction({}, form(signupForm)))).toBe("NEXT_REDIRECT:/painel");
    expect((await tenantRow("Studio Origem")).signupOrigin).toBeNull();
  });

  it("cadastro com o Google (que sai do site e volta) também grava a origem", async () => {
    state.jar.set("ea_google_pending", signPendingProfile(profile));
    state.jar.set(ORIGIN_COOKIE, serializeOrigin({ source: "meta", medium: "paid", campaign: "agenda_teste_dez26" }));
    expect(
      await redirectOf(
        googleActions.completeGoogleSignupAction({}, form({ businessName: "Studio Google", whatsapp: "11988887777" })),
      ),
    ).toBe("NEXT_REDIRECT:/painel");
    expect((await tenantRow("Studio Google")).signupOrigin).toEqual({
      source: "meta",
      medium: "paid",
      campaign: "agenda_teste_dez26",
    });
    expect(state.jar.has(ORIGIN_COOKIE)).toBe(false);
  });

  it("a ficha da plataforma devolve a origem do estabelecimento", async () => {
    const created = await signup(db, signupForm, new Date(), { source: "google", medium: "cpc" });
    const detail = await getPlatformTenant(db, created.tenantId);
    expect(detail?.signupOrigin).toEqual({ source: "google", medium: "cpc" });

    const other = await signup(db, { ...signupForm, email: "outro@gem.com", businessName: "Sem Origem" });
    expect((await getPlatformTenant(db, other.tenantId))?.signupOrigin).toBeNull();
  });
});
