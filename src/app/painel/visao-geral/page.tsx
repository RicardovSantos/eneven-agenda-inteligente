import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { BirthdaysCard } from "@/components/dashboard/birthdays-card";
import { DayBars } from "@/components/dashboard/day-bars";
import { MonthSwitcher } from "@/components/dashboard/month-switcher";
import { PendingReview, type PendingItem } from "@/components/dashboard/pending-review";
import { PerProfessional } from "@/components/dashboard/per-professional";
import { StatTiles } from "@/components/dashboard/stat-tiles";
import { TopServices } from "@/components/dashboard/top-services";
import { PUBLIC_HOST } from "@/lib/brand";
import { parseMonthParam } from "@/lib/dashboard-view";
import { formatShortDate, formatTime } from "@/lib/dates";
import { localDateOf } from "@/server/agenda/time";
import { listBirthdays } from "@/server/clients";
import { getDashboard, listPendingOutcomes } from "@/server/dashboard";
import { requirePanelRole } from "@/server/panel/roles";
import { isTenantReleased } from "@/server/tenants/release";
import { checkTenantQuota } from "@/server/whatsapp/quota";
import { and, eq, gte, lt, isNotNull, inArray, countDistinct } from "drizzle-orm";
import { bookings, whatsappMessages } from "@/db/schema";
import { withTenant } from "@/server/tenant-db";
import { addDaysToDate, zonedInstant } from "@/server/agenda/time";

export const metadata: Metadata = { title: "Visão geral" };

export default async function VisaoGeralPage({ searchParams }: PageProps<"/painel/visao-geral">) {
  const data = await requirePanelRole(["owner"]);
  const { session, timezone } = data;
  const now = new Date();
  const today = localDateOf(now, timezone);
  const month = parseMonthParam((await searchParams).mes, today.slice(0, 7));

  const db = await getDb();
  const first = `${today.slice(0, 7)}-01`;
  const next = `${addDaysToDate(`${first.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;
  const [dashboard, pending, quota, birthdays, confirmations] = await Promise.all([
    getDashboard(db, { tenantId: session.tenantId, month, timezone, now }),
    listPendingOutcomes(db, session.tenantId, now),
    checkTenantQuota(db, session.tenantId, now),
    listBirthdays(db, { tenantId: session.tenantId, userId: session.userId, role: "owner" }, { window: "week", now }),
    withTenant(db, session.tenantId, async (tx) => {
      const [row] = await tx.select({ reminders: countDistinct(whatsappMessages.bookingId), confirmed: countDistinct(bookings.id) }).from(whatsappMessages)
        .leftJoin(bookings, and(eq(bookings.id, whatsappMessages.bookingId), eq(bookings.tenantId, whatsappMessages.tenantId), isNotNull(bookings.confirmedViaWhatsappAt), gte(bookings.confirmedViaWhatsappAt, zonedInstant(first, 0, timezone)), lt(bookings.confirmedViaWhatsappAt, zonedInstant(next, 0, timezone))))
        .where(and(eq(whatsappMessages.tenantId, session.tenantId), inArray(whatsappMessages.templateType, ["reminder_eve", "reminder_2h"]), inArray(whatsappMessages.status, ["sent", "delivered", "read"]), gte(whatsappMessages.createdAt, zonedInstant(first, 0, timezone)), lt(whatsappMessages.createdAt, zonedInstant(next, 0, timezone))));
      return row;
    }),
  ]);

  const released = isTenantReleased({
    status: data.tenantStatus,
    trialEndsAt: data.trialEndsAt,
    pastDueAt: data.pastDueAt,
    emailVerified: data.linkEmailVerified,
  });
  const items: PendingItem[] = pending.map((p) => ({
    id: p.bookingId,
    when: `${formatShortDate(localDateOf(p.startsAt, timezone))} · ${formatTime(p.startsAt, timezone)}`,
    customer: p.customerName,
    totalCents: p.totalCents,
    services: p.services.join(", "),
  }));

  return (
    <div className="mx-auto flex w-full max-w-[1208px] flex-col gap-3 lg:gap-5">
      {/* Cabeçalho: faixa branca no celular, solto no computador */}
      <header className="-mx-4 -mt-6 flex flex-col gap-2.5 border-b border-line bg-surface px-4 pb-3 pt-4 lg:m-0 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-4 lg:border-0 lg:bg-transparent lg:p-0">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[1.375rem] font-semibold lg:text-[1.75rem]">Visão geral</h1>
          <p className="hidden text-sm text-ink-muted lg:block">
            Como o seu mês está indo, atualizado a cada agendamento.
          </p>
        </div>
        <MonthSwitcher month={month} />
      </header>

      <PendingReview items={items} />
      <BirthdaysCard items={birthdays.items} />
      <StatTiles data={dashboard} />
      <section className="rounded-card border border-line bg-surface p-5"><h2 className="font-semibold">Mensagens WhatsApp</h2><p>{quota.used} de {quota.total} mensagens usadas neste mês.</p>{!quota.allowed ? <p className="text-danger">Franquia esgotada. Use o WhatsApp manual para lembrar seus clientes.</p> : null}</section>
      <p className="text-sm text-ink-muted">Confirmações pelo WhatsApp entre atendimentos lembrados neste mês: {confirmations.reminders ? `${Math.round(confirmations.confirmed / confirmations.reminders * 100)}% (${confirmations.confirmed}/${confirmations.reminders})` : "sem lembretes enviados"}.</p>
      <DayBars
        days={dashboard.perDay}
        month={month}
        today={today}
        publicUrl={released ? `https://${PUBLIC_HOST}/${data.tenantSlug}` : null}
      />
      <div className="grid gap-3 lg:grid-cols-[repeat(auto-fit,minmax(340px,1fr))] lg:gap-4">
        <TopServices services={dashboard.topServices} />
        <PerProfessional professionals={dashboard.perProfessional} />
      </div>
    </div>
  );
}
