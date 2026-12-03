/**
 * Cálculo da comissão de um atendimento. Funções puras (sem banco), para o dinheiro ser testado à parte.
 *
 * Regra: cada serviço da reserva tem a sua porcentagem (a exceção do serviço vence a do profissional;
 * sem nenhuma das duas, o serviço não rende comissão). O desconto (valor cobrado menor que o total) é
 * rateado em proporção ao preço de cada serviço. Soma-se tudo em centavos exatos e arredonda **uma vez**
 * no fim (meio centavo para cima), para não acumular erro de arredondamento linha a linha.
 */

export type CommissionLine = { serviceId: string | null; priceCents: number };

export type CommissionInput = {
  lines: CommissionLine[];
  /** Total da reserva (soma dos serviços) no momento do agendamento. */
  totalCents: number;
  /** Valor realmente cobrado; nulo = foi cobrado o total. */
  chargedCents: number | null;
  /** % do profissional (nulo = sem comissão). */
  professionalPercent: number | null;
  /** Exceção por serviço: id do serviço → % (nulo/ausente = usa a do profissional). */
  serviceOverrides: ReadonlyMap<string, number | null>;
};

export function percentFor(
  serviceId: string | null,
  professionalPercent: number | null,
  overrides: ReadonlyMap<string, number | null>,
): number {
  const override = serviceId ? overrides.get(serviceId) : undefined;
  return override ?? professionalPercent ?? 0;
}

/** Comissão em centavos (inteiro, nunca negativa). */
export function computeCommissionCents(input: CommissionInput): number {
  const { lines, totalCents, professionalPercent, serviceOverrides } = input;
  const charged = input.chargedCents ?? totalCents;
  if (totalCents <= 0 || charged <= 0) return 0;
  // Σ preço × cobrado × % ÷ (total × 100), mantido como fração e arredondado só no fim.
  let numerator = 0;
  for (const line of lines) {
    numerator += line.priceCents * charged * percentFor(line.serviceId, professionalPercent, serviceOverrides);
  }
  const denominator = totalCents * 100;
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}
