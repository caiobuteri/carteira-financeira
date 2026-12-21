const INTEGER_FORMAT = new Intl.NumberFormat('pt-BR');

/** Formata centavos como reais sem passar por ponto flutuante: 123456 → "R$ 1.234,56". */
export function formatBrl(cents: number | bigint): string {
  const value = BigInt(cents);
  const sign = value < 0n ? '-' : '';
  const absolute = value < 0n ? -value : value;
  const reais = INTEGER_FORMAT.format(absolute / 100n);
  const centavos = (absolute % 100n).toString().padStart(2, '0');
  return `${sign}R$ ${reais},${centavos}`;
}
