/** Categorias fixas de despesa (valores gravados no banco) e seus nomes na tela. */
export const EXPENSE_CATEGORY_LIST = ["rent", "utilities", "supplies", "marketing", "taxes", "payroll", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORY_LIST)[number];

export const EXPENSE_LABELS: Record<ExpenseCategory, string> = {
  rent: "Aluguel",
  utilities: "Contas (água, luz, internet)",
  supplies: "Materiais e produtos",
  marketing: "Marketing",
  taxes: "Taxas e impostos",
  payroll: "Salários e retiradas",
  other: "Outros",
};
