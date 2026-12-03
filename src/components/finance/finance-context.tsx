"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Quais módulos financeiros o salão ligou. Desligado = "Atendido" continua sendo um toque só. */
type FinanceUi = { askPayment: boolean };
const FinanceContext = createContext<FinanceUi>({ askPayment: false });

export function FinanceProvider({ askPayment, children }: { askPayment: boolean; children: ReactNode }) {
  return <FinanceContext.Provider value={{ askPayment }}>{children}</FinanceContext.Provider>;
}

export const useFinanceUi = () => useContext(FinanceContext);
