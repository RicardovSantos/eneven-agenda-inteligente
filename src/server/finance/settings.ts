import { financeSettings } from "@/db/schema";
import type { Db } from "@/db/types";
import { withTenant } from "@/server/tenant-db";
import { readFinanceFlags, type FinanceFlags } from "./snapshot";

export type { FinanceFlags };

export const getFinanceFlags = (db: Db, tenantId: string): Promise<FinanceFlags> =>
  withTenant(db, tenantId, (tx) => readFinanceFlags(tx, tenantId));

/** Comissões implicam pedir valor e forma de pagamento ao atender: ligar uma liga a outra. */
export function normalizeFlags(input: Omit<FinanceFlags, "expensesEnabled"> & { expensesEnabled?: boolean }): FinanceFlags {
  return {
    commissionsEnabled: input.commissionsEnabled,
    paymentsEnabled: input.paymentsEnabled || input.commissionsEnabled,
    expensesEnabled: input.expensesEnabled === true,
  };
}

export async function saveFinanceFlags(db: Db, tenantId: string, input: Omit<FinanceFlags, "expensesEnabled"> & { expensesEnabled?: boolean }): Promise<FinanceFlags> {
  const flags = normalizeFlags(input);
  await withTenant(db, tenantId, (tx) =>
    tx
      .insert(financeSettings)
      .values({ tenantId, ...flags })
      .onConflictDoUpdate({ target: financeSettings.tenantId, set: { ...flags, updatedAt: new Date() } }),
  );
  return flags;
}

/** Pedir valor e forma de pagamento ao marcar "Atendido". */
export const anyFinanceModule = (f: FinanceFlags) => f.paymentsEnabled || f.commissionsEnabled;

/** Mostrar o item "Financeiro" no menu do proprietário. */
export const showFinanceMenu = (f: FinanceFlags) => f.paymentsEnabled || f.commissionsEnabled || f.expensesEnabled;
