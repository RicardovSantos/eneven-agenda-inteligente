type PgErrorShape = {
  code?: unknown;
  constraint?: unknown;
  constraint_name?: unknown;
  cause?: unknown;
};

/**
 * Detecta violação de constraint de exclusão (SQLSTATE 23P01), seguindo `cause`
 * (o Drizzle embrulha o erro do driver). Usado na trava de dupla reserva.
 */
export function isExclusionViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    if ((current as PgErrorShape).code === "23P01") return true;
    current = (current as PgErrorShape).cause;
  }
  return false;
}

/**
 * Deadlock (SQLSTATE 40P01): com várias reservas disputando o mesmo horário ao mesmo tempo, o Postgres
 * pode derrubar uma das transações em vez de recusá-la pela trava de exclusão. Nada foi gravado.
 */
export function isDeadlock(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    if ((current as PgErrorShape).code === "40P01") return true;
    current = (current as PgErrorShape).cause;
  }
  return false;
}

/** Disputa por um horário: violação da trava de dupla reserva ou deadlock entre reservas simultâneas. */
export const isSlotConflict = (error: unknown): boolean => isExclusionViolation(error) || isDeadlock(error);

/**
 * O Drizzle embrulha o erro do driver (`error.cause`). Detecta violação de
 * unicidade (23505) de uma constraint específica, tanto com postgres-js
 * (`constraint_name`) quanto com PGlite/pg (`constraint`).
 */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const e = current as PgErrorShape;
    if (
      e.code === "23505" &&
      (e.constraint === constraint || e.constraint_name === constraint)
    ) {
      return true;
    }
    current = e.cause;
  }
  return false;
}
