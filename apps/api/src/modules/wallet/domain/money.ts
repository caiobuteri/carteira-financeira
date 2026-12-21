import { formatBrl } from '../../../shared/domain/currency.js';
import { InvalidAmountError } from './wallet.errors.js';

/**
 * Valor monetário em centavos inteiros (BRL), nunca negativo. bigint evita qualquer
 * erro de ponto flutuante (0.1 + 0.2 !== 0.3) e mapeia direto para o BIGINT do banco.
 */
export class Money {
  static readonly ZERO = new Money(0n);

  private constructor(readonly cents: bigint) {}

  static fromCents(cents: number | bigint): Money {
    if (typeof cents === 'number' && !Number.isSafeInteger(cents)) throw new InvalidAmountError();
    const value = BigInt(cents);
    if (value < 0n) throw new InvalidAmountError();
    return new Money(value);
  }

  add(other: Money): Money {
    return new Money(this.cents + other.cents);
  }

  subtract(other: Money): Money {
    if (other.cents > this.cents) throw new RangeError('Money não pode ficar negativo');
    return new Money(this.cents - other.cents);
  }

  isPositive(): boolean {
    return this.cents > 0n;
  }

  isGreaterThan(other: Money): boolean {
    return this.cents > other.cents;
  }

  equals(other: Money): boolean {
    return this.cents === other.cents;
  }

  /** Para JSON. Seguro até Number.MAX_SAFE_INTEGER centavos (~90 trilhões de reais). */
  toNumber(): number {
    const value = Number(this.cents);
    if (!Number.isSafeInteger(value)) throw new RangeError('Valor excede o inteiro seguro do JSON');
    return value;
  }

  /** Formatação exata (sem passar por float): R$ 1.234,56 */
  format(): string {
    return formatBrl(this.cents);
  }
}
