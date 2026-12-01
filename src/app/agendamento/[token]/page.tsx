import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { DepositPayment } from "@/components/booking/deposit-payment";
import { ManageBooking } from "@/components/booking/manage-booking";
import { PublicShell } from "@/components/booking/shell";
import { loadPublicHeader } from "@/server/public/header";
import { getManageView } from "@/server/public/manage";

// O token está na URL: nada de cache, nada de indexação e nenhum referrer saindo desta página.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Seu agendamento",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ManageBookingPage({ params }: PageProps<"/agendamento/[token]">) {
  const { token } = await params;
  const db = await getDb();
  const view = await getManageView(db, token);
  if (!view) notFound();

  const { tenant, booking, deposit, canConfirm, canChange, canReschedule } = view;
  const { today } = await loadPublicHeader(db, tenant);
  const bookingTenant = {
    slug: tenant.slug,
    name: tenant.name,
    brandColor: tenant.brandColor,
    logoUrl: tenant.logoUrl,
    whatsapp: tenant.whatsapp,
    address: tenant.address,
    subtitle: null,
    timezone: tenant.timezone,
  };

  if (booking.status === "awaiting_deposit" && deposit) {
    return (
      <PublicShell brandColor={tenant.brandColor}>
        <DepositPayment token={token} tenant={bookingTenant} booking={booking} deposit={deposit} />
      </PublicShell>
    );
  }

  return (
    <PublicShell brandColor={tenant.brandColor}>
      <ManageBooking
        token={token}
        tenant={bookingTenant}
        depositPaidCents={deposit?.status === "approved" ? deposit.amountCents : undefined}
        booking={booking}
        canConfirm={canConfirm}
        canChange={canChange}
        canReschedule={canReschedule}
        today={today}
      />
    </PublicShell>
  );
}
