import { Money } from './money.js';
import { InvalidAmountError } from './wallet.errors.js';

describe('Money', () => {
  it('aceita apenas inteiros não negativos', () => {
    expect(Money.fromCents(1050).cents).toBe(1050n);
    expect(() => Money.fromCents(-1)).toThrow(InvalidAmountError);
    expect(() => Money.fromCents(10.5)).toThrow(InvalidAmountError);
    expect(() => Money.fromCents(Number.MAX_SAFE_INTEGER + 1)).toThrow(InvalidAmountError);
  });

  it('soma sem erro de ponto flutuante', () => {
    expect(Money.fromCents(10).add(Money.fromCents(20)).cents).toBe(30n);
  });

  it('nunca fica negativo', () => {
    expect(() => Money.fromCents(10).subtract(Money.fromCents(11))).toThrow(RangeError);
  });

  it.each([
    [0, 'R$ 0,00'],
    [5, 'R$ 0,05'],
    [123456, 'R$ 1.234,56'],
    [5_000_000, 'R$ 50.000,00'],
  ])('formata %i centavos como %s', (cents, expected) => {
    expect(Money.fromCents(cents).format()).toBe(expected);
  });
});
