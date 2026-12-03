import { diffDays } from "@/server/agenda/time";

/**
 * Datas de aniversário (só dia e mês). Funções puras: o "hoje" chega como "yyyy-MM-dd" no fuso do
 * estabelecimento. Quem nasceu em 29/02 comemora em 28/02 nos anos que não são bissextos.
 */

export type BirthdayWindow = "today" | "week" | "month";

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

function daysInMonth(month: number, year: number): number {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Dia e mês existem no calendário (29/02 vale; 30/02 e 31/04 não). */
export function isValidBirthday(day: number, month: number): boolean {
  return Number.isInteger(day) && Number.isInteger(month) && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(month, 2000);
}

/** Data ("yyyy-MM-dd") em que o aniversário cai no ano informado. */
export function birthdayInYear(day: number, month: number, year: number): string {
  const d = month === 2 && day === 29 && !isLeap(year) ? 28 : day;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Dias de calendário de `today` até o próximo aniversário (0 = hoje; vira o ano se já passou). */
export function daysUntilBirthday(day: number, month: number, today: string): number {
  const year = Number(today.slice(0, 4));
  const thisYear = diffDays(today, birthdayInYear(day, month, year));
  return thisYear >= 0 ? thisYear : diffDays(today, birthdayInYear(day, month, year + 1));
}

/**
 * Quantos dias separam `today` do aniversário na janela pedida, ou `null` se não entra.
 * `today`: só hoje. `week`: hoje e os próximos 6 dias. `month`: todo o mês corrente, inclusive quem já
 * passou (valor negativo), para o dono ver quem faltou parabenizar.
 */
export function birthdayOffset(day: number, month: number, today: string, window: BirthdayWindow): number | null {
  if (window === "month") {
    const year = Number(today.slice(0, 4));
    const date = birthdayInYear(day, month, year);
    return date.slice(5, 7) === today.slice(5, 7) ? diffDays(today, date) : null;
  }
  const until = daysUntilBirthday(day, month, today);
  return until <= (window === "today" ? 0 : 6) ? until : null;
}
