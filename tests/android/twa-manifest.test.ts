import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildManifest } from "@/lib/pwa-manifest";

const root = path.resolve(__dirname, "../..");
const raw = readFileSync(path.join(root, "android/twa/twa-manifest.json"), "utf8");
const twa = JSON.parse(raw) as Record<string, unknown> & {
  shortcuts: Array<{ name: string; shortName: string; url: string; chosenIconUrl?: string }>;
};
const HOST = "agenda.eneven.com.br";

/** Arquivo local que serve uma URL pública do site (os ícones ficam em public/app-icons). */
function localFileFor(url: string): string {
  const { pathname } = new URL(url);
  return path.join(root, "public", pathname);
}

describe("QA do twa-manifest.json (app Android)", () => {
  it("identidade: pacote permanente, domínio de produção e nomes dentro dos limites da Play", () => {
    expect(twa.packageId).toBe("br.com.eneven.agenda");
    expect(twa.host).toBe(HOST);
    // A ficha da Play aceita título de até 30 caracteres; o nome sob o ícone fica legível até ~13.
    expect(String(twa.name).length).toBeLessThanOrEqual(30);
    expect(String(twa.launcherName).length).toBeLessThanOrEqual(13);
  });

  it("abre o painel marcando a origem do app e só captura links de /painel", () => {
    expect(twa.startUrl).toBe("/painel?origem=app");
    // Links de cobrança (/ir_assinatura) e páginas públicas dos salões precisam abrir no navegador.
    expect(twa.fullScopeUrl).toBe(`https://${HOST}/painel`);
  });

  it("nível de Android e de API: mínimo 24 e versão que sobe de forma válida", () => {
    expect(twa.minSdkVersion).toBe(24);
    expect(Number.isInteger(twa.appVersionCode)).toBe(true);
    expect(twa.appVersionCode as number).toBeGreaterThanOrEqual(1);
    expect(String(twa.appVersionName)).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("login com Google precisa de Custom Tabs (WebView é bloqueado pelo Google)", () => {
    expect(twa.fallbackType).toBe("customtabs");
    expect(twa.display).toBe("standalone");
  });

  it("notificações ligadas e sem recursos que exigiriam declarações extras na Play", () => {
    expect(twa.enableNotifications).toBe(true);
    expect(twa.features).toEqual({});
    expect(twa.isChromeOSOnly).toBe(false);
    expect(twa.isMetaQuest).toBe(false);
    expect((twa.alphaDependencies as { enabled: boolean }).enabled).toBe(false);
  });

  it("todo endereço do manifesto é https do domínio de produção (nada de localhost nem http)", () => {
    const urls: string[] = [];
    const walk = (value: unknown) => {
      if (typeof value === "string" && /^https?:\/\//.test(value)) urls.push(value);
      else if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") Object.values(value).forEach(walk);
    };
    walk(twa);
    expect(urls.length).toBeGreaterThan(5);
    for (const url of urls) {
      const parsed = new URL(url);
      expect(parsed.protocol).toBe("https:");
      expect(parsed.hostname).toBe(HOST);
    }
  });

  it("ícones do app existem no repositório (o Bubblewrap baixa pela URL de produção)", () => {
    for (const key of ["iconUrl", "maskableIconUrl", "monochromeIconUrl"]) {
      const file = localFileFor(String(twa[key]));
      expect(existsSync(file), `${key} → ${file}`).toBe(true);
    }
  });

  it("atalhos espelham o manifesto do site e carregam origem=app (mantêm a cobrança escondida)", () => {
    const web = buildManifest().shortcuts ?? [];
    expect(twa.shortcuts).toHaveLength(web.length);
    for (const shortcut of twa.shortcuts) {
      const url = new URL(shortcut.url);
      expect(url.pathname).toBe("/painel");
      expect(url.searchParams.get("origem")).toBe("app");
      expect(shortcut.shortName.length).toBeLessThanOrEqual(12);
      expect(existsSync(localFileFor(String(shortcut.chosenIconUrl)))).toBe(true);
    }
    const webTargets = web.map((item) => new URL(item.url, `https://${HOST}`).search.replace(/&origem=app/, ""));
    const appTargets = twa.shortcuts.map((item) => new URL(item.url).search.replace(/&origem=app/, ""));
    for (const target of appTargets) {
      expect(webTargets.some((web) => web.replace(/^\?/, "") === target.replace(/^\?/, "").replace(/(^|&)origem=app/, ""))).toBe(true);
    }
  });

  it("nenhum segredo no manifesto: a chave só é referenciada por caminho e apelido", () => {
    expect(twa.signingKey).toEqual({ path: "./android.keystore", alias: "eneven-agenda" });
    expect(raw).not.toMatch(/password|senha|storepass|keypass/i);
  });

  it("o .gitignore da pasta bloqueia chave, build e pacotes", () => {
    const ignore = readFileSync(path.join(root, "android/twa/.gitignore"), "utf8");
    for (const pattern of ["*.keystore", "*.jks", "keystore.properties", "*.apk", "*.aab", "app/", "build/"]) {
      expect(ignore.split("\n")).toContain(pattern);
    }
  });

  it("o PWA do site e o app concordam no id e nas cores", () => {
    const web = buildManifest();
    expect(web.id).toBe("/painel");
    expect(twa.themeColor).toBe(web.theme_color);
    expect(twa.backgroundColor).toBe(web.background_color);
  });
});
