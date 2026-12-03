import { and, eq } from "drizzle-orm";
import { bookingServices, financeSettings, professionals, professionalServices } from "@/db/schema";
import type { TenantTx as Tx } from "@/server/tenant-db";
import { computeCommissionCents } from "./commission";

export type PaymentMethod = "cash" | "pix" | "debit" | "credit" | "other";
export const PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "pix", "debit", "credit", "other"];
export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Débito",
  credit: "Crédito",
  other: "Outro",
};

export type FinanceFlags = { paymentsEnabled: boolean; commissionsEnabled: boolean; expensesEnabled: boolean };

export async function readFinanceFlags(tx: Tx, tenantId: string): Promise<FinanceFlags> {
  const [row] = await tx
    .select({ paymentsEnabled: financeSettings.paymentsEnabled, commissionsEnabled: financeSettings.commissionsEnabled, expensesEnabled: financeSettings.expensesEnabled })
    .from(financeSettings)
    .where(eq(financeSettings.tenantId, tenantId))
    .limit(1);
  return row ?? { paymentsEnabled: false, commissionsEnabled: false, expensesEnabled: false };
}

/** Comissão de uma reserva com as porcentagens de agora (a foto que fica gravada na reserva). */
export async function commissionForBooking(
  tx: Tx,
  tenantId: string,
  booking: { id: string; professionalId: string; totalCents: number },
  chargedCents: number | null,
): Promise<number> {
  const [prof] = await tx
    .select({ percent: professionals.commissionPercent })
    .from(professionals)
    .where(and(eq(professionals.tenantId, tenantId), eq(professionals.id, booking.professionalId)))
    .limit(1);
  const lines = await tx
    .select({ serviceId: bookingServices.serviceId, priceCents: bookingServices.priceCents })
    .from(bookingServices)
    .where(and(eq(bookingServices.tenantId, tenantId), eq(bookingServices.bookingId, booking.id)));
  const overrideRows = await tx
    .select({ serviceId: professionalServices.serviceId, percent: professionalServices.commissionPercent })
    .from(professionalServices)
    .where(and(eq(professionalServices.tenantId, tenantId), eq(professionalServices.professionalId, booking.professionalId)));
  return computeCommissionCents({
    lines,
    totalCents: booking.totalCents,
    chargedCents,
    professionalPercent: prof?.percent ?? null,
    serviceOverrides: new Map(overrideRows.map((r) => [r.serviceId, r.percent])),
  });
}
