"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import type { Db } from "@/db/types";
import { SESSION_COOKIE } from "@/server/auth/cookie-names";
import { requireSuperAdminSession } from "@/server/auth/guard";
import { billingConfig } from "@/server/billing/mode";
import { syncTenantPrice } from "@/server/billing/discount-sync";
import { DiscountError, endActiveDiscount, grantDiscount } from "@/server/billing/discounts";
import {
  activateTenant,
  blockTenant,
  cancelTenant,
  changePlan,
  createTenantByAdmin,
  extendTrial,
  type AdminActor,
} from "@/server/platform/actions";
import { PlatformError } from "@/server/platform/errors";
import { setPaymentGateway } from "@/server/platform/payment-gateways";
import { sendOwnerAccessInvite } from "@/server/platform/owner-invite";
import { updatePlan, type PlanInput } from "@/server/platform/plans";
import { endSupport, startSupport } from "@/server/platform/support";
import { TeamError } from "@/server/team/errors";

/**
 * Ações da plataforma (`/admin`). Cada uma revalida o super-admin na própria
 * chamada (o guard redireciona quem não for) e monta o `AdminActor` a partir da
 * sessão: nada de identidade vem do cliente.
 */

export type AdminActionResult =
  | { ok: true; message: string; tenantId?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const GENERIC_ERROR = "Não foi possível concluir agora. Tente novamente em instantes.";

type AdminContext = { db: Db; actor: AdminActor; token: string; tenantId: string | null };

async function adminContext(): Promise<AdminContext> {
  // Fora do try/catch das ações: o redirecionamento do guard precisa seguir adiante.
  const session = await requireSuperAdminSession();
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  return { db: await getDb(), actor: { userId: session.userId }, token, tenantId: session.tenantId };
}

function failure(error: unknown, label: string): AdminActionResult {
  if (error instanceof DiscountError) return { ok: false, error: error.message };
  if (error instanceof PlatformError) {
    return { ok: false, error: error.message, fieldErrors: error.fieldErrors };
  }
  if (error instanceof TeamError) {
    return { ok: false, error: "Não encontramos o dono deste estabelecimento." };
  }
  console.error(`Falha em ${label}`, error instanceof Error ? error.name : error);
  return { ok: false, error: GENERIC_ERROR };
}

async function run(
  label: string,
  message: string,
  work: (ctx: AdminContext) => Promise<{ tenantId?: string } | void>,
): Promise<AdminActionResult> {
  const ctx = await adminContext();
  try {
    const extra = await work(ctx);
    revalidatePath("/admin", "layout");
    return {
      ok: true,
      message,
      ...(extra && extra.tenantId ? { tenantId: extra.tenantId } : {}),
    };
  } catch (error) {
    return failure(error, label);
  }
}

export async function createTenantAction(input: unknown): Promise<AdminActionResult> {
  return run("criar estabelecimento", "Estabelecimento criado", async ({ db, actor }) => {
    const raw = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
    const created = await createTenantByAdmin(db, actor, {
      businessName: raw.businessName as string,
      ownerName: raw.ownerName as string,
      ownerEmail: raw.ownerEmail as string,
      whatsapp: raw.whatsapp as string,
      planId: raw.planId as string,
      trialDays: raw.trialDays as number,
    });
    return { tenantId: created.tenantId };
  });
}

export async function changePlanAction(tenantId: string, planId: string): Promise<AdminActionResult> {
  return run("trocar plano", "Plano alterado", ({ db, actor }) =>
    changePlan(db, actor, String(tenantId), String(planId)),
  );
}

export async function extendTrialAction(tenantId: string, days: 7 | 14 | 30): Promise<AdminActionResult> {
  return run(
    "estender teste",
    `Teste estendido em ${Number(days)} dias`,
    ({ db, actor }) => extendTrial(db, actor, String(tenantId), days),
  );
}

export async function activateTenantAction(tenantId: string): Promise<AdminActionResult> {
  return run("ativar assinatura", "Assinatura ativada", ({ db, actor }) =>
    activateTenant(db, actor, String(tenantId)),
  );
}

export async function blockTenantAction(tenantId: string): Promise<AdminActionResult> {
  return run("bloquear estabelecimento", "Estabelecimento bloqueado", ({ db, actor }) =>
    blockTenant(db, actor, String(tenantId)),
  );
}

export async function cancelTenantAction(tenantId: string): Promise<AdminActionResult> {
  return run("cancelar conta", "Conta cancelada", ({ db, actor }) =>
    cancelTenant(db, actor, String(tenantId)),
  );
}

export async function updatePlanAction(planId: string, input: unknown): Promise<AdminActionResult> {
  return run("salvar plano", "Plano salvo", ({ db, actor }) =>
    updatePlan(db, actor, String(planId), (typeof input === "object" && input !== null ? input : {}) as PlanInput),
  );
}

/** Provedor padrão de uma forma de pagamento (só novas contratações). Só o superadmin; o servidor valida tudo. */
export async function setPaymentGatewayAction(input: unknown): Promise<AdminActionResult> {
  const raw = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  return run("salvar provedor de pagamento", "Provedor salvo", async ({ db, actor }) => {
    await setPaymentGateway(db, actor, { method: raw.method, provider: raw.provider });
  });
}

/** Envia ao dono o convite para criar a senha (o e-mail sai pelo servidor; o token nunca passa por aqui). */
export async function sendOwnerInviteAction(tenantId: string): Promise<AdminActionResult> {
  const ctx = await adminContext();
  try {
    const { emailSent } = await sendOwnerAccessInvite(ctx.db, ctx.actor, String(tenantId));
    revalidatePath("/admin", "layout");
    if (!emailSent) {
      return { ok: false, error: "O convite foi criado, mas o e-mail não pôde ser enviado agora." };
    }
    return { ok: true, message: "Acesso enviado por e-mail" };
  } catch (error) {
    return failure(error, "enviar acesso ao dono");
  }
}

/** "Entrar como o estabelecimento": inicia o suporte na própria sessão e abre o painel dele. */
export async function enterSupportAction(tenantId: string): Promise<AdminActionResult> {
  const ctx = await adminContext();
  try {
    await startSupport(ctx.db, ctx.token, ctx.actor, String(tenantId));
  } catch (error) {
    return failure(error, "entrar como o estabelecimento");
  }
  redirect("/painel");
}

/** "Voltar à plataforma" (faixa do painel): encerra o suporte e volta à ficha do estabelecimento. */
export async function leaveSupportAction(): Promise<AdminActionResult> {
  const ctx = await adminContext();
  try {
    await endSupport(ctx.db, ctx.token, ctx.actor);
  } catch (error) {
    // Já fora do suporte (saiu em outra aba, por exemplo, e esta tela ficou velha): o destino
    // é o mesmo, então segue para a plataforma em vez de mostrar erro.
    if (error instanceof PlatformError && error.code === "invalid_state") redirect("/admin");
    return failure(error, "voltar à plataforma");
  }
  redirect(ctx.tenantId ? `/admin/estabelecimentos/${ctx.tenantId}` : "/admin");
}

/**
 * Preço combinado de um estabelecimento (fixo ou percentual, por N cobranças ou até uma data). Valida tudo no
 * servidor; depois tenta acertar o valor do cartão na hora (se falhar, o ciclo de cobrança resolve).
 */
export async function grantDiscountAction(tenantId: string, input: unknown): Promise<AdminActionResult> {
  return run("conceder preço combinado", "Preço combinado salvo", async ({ db, actor }) => {
    const raw = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
    const endsAtText = typeof raw.endsAt === "string" && raw.endsAt ? raw.endsAt : null;
    // A data escolhida vale até o fim desse dia, no fuso de Brasília.
    const endsAt = endsAtText && /^\d{4}-\d{2}-\d{2}$/.test(endsAtText) ? new Date(`${endsAtText}T23:59:59-03:00`) : null;
    if (endsAtText && !endsAt) throw new DiscountError("Data de fim inválida.");
    await grantDiscount(db, {
      tenantId: String(tenantId), actorUserId: actor.userId,
      kind: raw.kind === "percent" ? "percent" : "fixed_price",
      value: Number(raw.value), months: endsAt ? null : Number(raw.months), endsAt,
      reason: String(raw.reason ?? ""), replace: raw.replace === true,
    });
    await syncTenantPrice(db, String(tenantId), billingConfig()).catch(() => undefined);
  });
}

/** Encerra o preço combinado ativo; o cartão volta ao preço do plano (na hora, se der, ou no próximo ciclo). */
export async function endDiscountAction(tenantId: string): Promise<AdminActionResult> {
  return run("encerrar preço combinado", "Preço combinado encerrado", async ({ db, actor }) => {
    const ended = await endActiveDiscount(db, { tenantId: String(tenantId), reason: "revoked", actorUserId: actor.userId });
    if (!ended) throw new DiscountError("Não há preço combinado ativo.");
    await syncTenantPrice(db, String(tenantId), billingConfig()).catch(() => undefined);
  });
}
