import { RegisterSw } from "@/components/pwa/register-sw";
import { InstallHint } from "@/components/pwa/install-hint";
import { PushPrompt } from "@/components/pwa/push-prompt";
import { PushKeeper } from "@/components/pwa/push-keeper";
import { livePushEnabled } from "@/server/push/mode";
import { PanelShell } from "@/components/panel/panel-shell";
import { ReadOnlyBanner } from "@/components/panel/read-only-banner";
import { SessionContextWatcher } from "@/components/panel/session-context-watcher";
import { SupportBanner } from "@/components/panel/support-banner";
import { FinanceProvider } from "@/components/finance/finance-context";
import { ToastProvider } from "@/components/ui/toast";
import { PUBLIC_HOST } from "@/lib/brand";
import { PWA_METADATA } from "@/lib/pwa-manifest";
import { HIDE_IN_APP } from "@/lib/twa";
import { buildWhatsAppLink } from "@/lib/whatsapp";
import Link from "next/link";
import { getPanelData } from "@/server/panel/data";
import { billingGraceEndsAt, isTenantActive, isTenantReleased } from "@/server/tenants/release";

export const metadata = PWA_METADATA;

export default async function PainelLayout({
  children,
}: LayoutProps<"/painel">) {
  const { userName, tenantName, tenantSlug, tenantStatus, trialEndsAt, pastDueAt, timezone, session, onboardingCompletedAt, linkEmailVerified, askPayment, financeNav } =
    await getPanelData();

  const supportBanner = session.support ? <SupportBanner tenantName={tenantName} /> : null;
  // Confere se a conta desta aba ainda é a da sessão (outra aba pode ter trocado).
  const watcher = <SessionContextWatcher tenantId={session.tenantId} support={session.support} tenantName={tenantName} />;

  // Enquanto o proprietário não conclui (ou pula) os primeiros passos, só a
  // tela do assistente existe, sem menu: as demais páginas redirecionam para
  // ela (`requireOnboarded`) e o menu só volta quando o assistente termina.
  if (session.role === "owner" && onboardingCompletedAt === null) {
    return (
      <ToastProvider>
        {supportBanner}
        {watcher}
        {children}
        <RegisterSw />
      </ToastProvider>
    );
  }

  const released = isTenantReleased({
    status: tenantStatus,
    trialEndsAt,
    pastDueAt,
    emailVerified: linkEmailVerified,
  });
  const label = `${PUBLIC_HOST}/${tenantSlug}`;
  const readOnly = !isTenantActive({ status: tenantStatus, trialEndsAt, pastDueAt });
  const graceEnd = billingGraceEndsAt(pastDueAt);
  const graceLabel = graceEnd ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: timezone }).format(graceEnd) : null;
  const supportPhone = process.env.SUPPORT_WHATSAPP?.trim();
  const whatsappUrl = supportPhone
    ? buildWhatsAppLink(supportPhone, `Olá! Preciso de ajuda com a agenda do ${tenantName}.`)
    : null;

  return (
    <ToastProvider>
      {supportBanner}
      {watcher}
      <PanelShell
        support={session.support}
        userName={userName}
        tenantName={tenantName}
        publicLink={released ? { label, url: `https://${label}` } : null}
        role={session.role!}
        isSuperAdmin={session.isSuperAdmin}
        financeNav={financeNav}
        notice={readOnly ? <ReadOnlyBanner whatsappUrl={whatsappUrl} billingUrl={tenantStatus === "past_due" && session.role === "owner" ? "/painel/configuracoes/assinatura" : undefined} /> : tenantStatus === "past_due" && session.role === "owner" ? <div role="status" className="bg-amber-100 p-3 text-amber-900">Pagamento pendente. {graceLabel ? `A carência termina em ${graceLabel}. ` : ""}<Link href="/painel/configuracoes/assinatura" {...HIDE_IN_APP} className="font-semibold underline">Ver plano e faturas</Link></div> : null}
      >
        {session.role === "owner" && !session.support && livePushEnabled() && process.env.PUSH_VAPID_PUBLIC_KEY ? <><PushKeeper publicKey={process.env.PUSH_VAPID_PUBLIC_KEY} /><PushPrompt publicKey={process.env.PUSH_VAPID_PUBLIC_KEY} /></> : null}
        <FinanceProvider askPayment={askPayment}>{children}</FinanceProvider>
        <InstallHint />
        <RegisterSw />
      </PanelShell>
    </ToastProvider>
  );
}
