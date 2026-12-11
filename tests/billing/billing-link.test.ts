import { describe, expect, it, vi } from "vitest";
import { memberships, users } from "@/db/schema";
import { sendChargeOverdueNotice, sendDiscountEndingNotice, sendOwnerBillingNotice, sendRenewalNotice, sendTrialNotice } from "@/server/billing/owner-notice";
import { seedTenant } from "../helpers/agenda-fixtures";
import { createTestDb } from "../helpers/test-db";
import { BILLING_LINK_PATH, BILLING_PAGE_PATH } from "@/lib/billing-link";
import { GET } from "@/app/ir_assinatura/route";
import { RESERVED_SLUGS, slugify } from "@/server/tenants/slug";

const sent = vi.hoisted(() => ({ mail: vi.fn(async (...args: unknown[]) => { void args; }) }));
vi.mock("@/server/email/send", () => ({ sendEmail: sent.mail }));

describe("link de cobrança fora do escopo do app Android", () => {
  it("fica fora de /painel (o app só captura /painel) e leva à tela de assinatura", () => {
    expect(BILLING_LINK_PATH.startsWith("/painel")).toBe(false);
    expect(BILLING_PAGE_PATH).toBe("/painel/configuracoes/assinatura");
  });

  it("nenhum salão consegue ter este endereço: o link público só aceita a-z, 0-9 e hífen", () => {
    const segment = BILLING_LINK_PATH.slice(1);
    expect(segment).toMatch(/_/);
    expect(slugify(segment)).not.toBe(segment); // o gerador troca o sublinhado por hífen
    expect(slugify(segment)).toMatch(/^[a-z0-9-]+$/);
    expect(RESERVED_SLUGS).not.toContain(segment); // reservar não é necessário: formato já impede
  });

  it("GET redireciona 307 para a assinatura, com endereço relativo e sem cache", () => {
    const response = GET();
    expect(response.status).toBe(307);
    // Relativo: atrás do proxy da VPS o host interno do container nunca vaza.
    expect(response.headers.get("location")).toBe(BILLING_PAGE_PATH);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.body).toBeNull();
  });

  it("não repassa parâmetros do pedido (sem redirecionamento aberto)", () => {
    // A rota nem lê o pedido: o destino é uma constante.
    expect(GET.length).toBe(0);
    expect(GET().headers.get("location")).not.toMatch(/^https?:|\/\//);
  });
});

describe("e-mails ao dono usam o link de cobrança fora do app", () => {
  it("todos os cinco avisos levam por /ir_assinatura (nunca direto para /painel)", async () => {
    vi.stubEnv("APP_URL", "https://agenda.exemplo.com");
    const db = await createTestDb();
    const tenant = await seedTenant(db);
    const [owner] = await db.insert(users).values({ name: "Dona", email: "dona@example.com", emailVerifiedAt: new Date() }).returning();
    await db.insert(memberships).values({ tenantId: tenant.id, userId: owner.id, role: "owner" });
    const when = new Date("2030-03-12T15:00:00Z");
    const sends = [
      () => sendOwnerBillingNotice(db, tenant.id),
      () => sendTrialNotice(db, tenant.id, "ending", when),
      () => sendRenewalNotice(db, tenant.id, when),
      () => sendChargeOverdueNotice(db, tenant.id),
      () => sendDiscountEndingNotice(db, tenant.id, when, "R$ 49,00"),
    ];
    for (const send of sends) {
      sent.mail.mockClear();
      await send();
      expect(sent.mail).toHaveBeenCalledTimes(1);
      const message = sent.mail.mock.calls[0][0] as { text: string; html: string };
      for (const body of [message.text, message.html]) {
        expect(body).toContain("https://agenda.exemplo.com/ir_assinatura");
        expect(body).not.toContain("/painel/configuracoes/assinatura");
      }
    }
    vi.unstubAllEnvs();
  });
});
