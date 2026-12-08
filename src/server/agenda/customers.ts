import { and, eq } from "drizzle-orm";
import { customers } from "@/db/schema";
import type { Db } from "@/db/types";
import { normalizeBrazilPhone } from "@/lib/phone";
import { BookingError } from "./errors";

export type CustomerInput = {
  name: string;
  phone: string;
  email?: string | null;
  /** Aniversário (dia e mês), os dois juntos. Já validado por quem chama. */
  birthDay?: number | null;
  birthMonth?: number | null;
};

/**
 * Cria ou atualiza o cliente do tenant pelo telefone normalizado. Em cliente
 * existente, o nome só muda se o novo não for vazio e o e-mail só se vier.
 * Origem "public" nunca sobrescreve dados já preenchidos (curados pela equipe):
 * só completa nome/e-mail/aniversário vazios.
 * `tx` deve ser a transação de `withTenant`.
 */
export async function upsertCustomer(
  tx: Db,
  tenantId: string,
  input: CustomerInput,
  source: "public" | "panel" = "panel",
): Promise<{ id: string; created: boolean }> {
  const phone = normalizeBrazilPhone(input.phone);
  if (!phone) throw new BookingError("invalid_selection", "Telefone inválido.");
  const name = input.name.trim();
  const email = input.email?.trim() || null;
  const hasBirthday = input.birthDay != null && input.birthMonth != null;
  const birth = hasBirthday ? { birthDay: input.birthDay!, birthMonth: input.birthMonth! } : {};

  const find = () =>
    tx
      .select({ id: customers.id, name: customers.name, email: customers.email, birthDay: customers.birthDay })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.phone, phone)))
      .limit(1);

  let [row] = await find();
  let created = false;
  if (!row) {
    // Se outra transação criou o mesmo telefone agora, o conflito é ignorado
    // e relemos a linha existente.
    const inserted = await tx
      .insert(customers)
      .values({ tenantId, name: name || "Cliente", phone, email, ...birth })
      .onConflictDoNothing({ target: [customers.tenantId, customers.phone] })
      .returning({ id: customers.id });
    [row] = await find();
    if (!row) throw new Error("Falha ao registrar o cliente");
    // Só é "criado" quando esta transação inseriu a linha (em corrida, quem perdeu trata como existente).
    created = inserted.length > 0;
  }
  if (created) return { id: row.id, created: true };

  const patch: Partial<typeof customers.$inferInsert> = {};
  if (name && (source === "panel" || !row.name.trim())) patch.name = name;
  if (email && (source === "panel" || !row.email)) patch.email = email;
  if (hasBirthday && (source === "panel" || row.birthDay === null)) Object.assign(patch, birth);
  if (Object.keys(patch).length > 0) {
    await tx
      .update(customers)
      .set(patch)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.id, row.id)));
  }
  return { id: row.id, created: false };
}
