const INTEGER = new Intl.NumberFormat('pt-BR');

/** Centavos → "R$ 1.234,56", sem passar por ponto flutuante (mesma regra do backend). */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  const reais = INTEGER.format(Math.trunc(absolute / 100));
  const centavos = String(absolute % 100).padStart(2, '0');
  return `${sign}R$ ${reais},${centavos}`;
}

/** "1.234,56" com o ponto de milhar opcional, ou "1234,5", ou "10". */
const AMOUNT = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;

/**
 * Texto digitado → centavos inteiros, ou null se não for um valor válido.
 * Formato brasileiro: vírgula nos centavos. "10.50" é recusado de propósito, porque
 * seria ambíguo com o ponto de milhar ("1.050" = mil e cinquenta).
 */
export function parseAmountToCents(input: string): number | null {
  const match = AMOUNT.exec(input.trim().replace(/^R\$\s*/, ''));
  if (!match?.[1]) return null;

  const reais = Number(match[1].replaceAll('.', ''));
  const centavos = Number((match[2] ?? '').padEnd(2, '0'));
  const cents = reais * 100 + centavos;
  return Number.isSafeInteger(cents) ? cents : null;
}
