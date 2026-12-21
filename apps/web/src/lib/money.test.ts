import { describe, expect, it } from 'vitest';
import { formatCents, parseAmountToCents } from './money';

describe('formatCents', () => {
  it.each([
    [0, 'R$ 0,00'],
    [5, 'R$ 0,05'],
    [1_050, 'R$ 10,50'],
    [123_456, 'R$ 1.234,56'],
    [-2_500, '-R$ 25,00'],
  ])('%i → %s', (cents, expected) => {
    expect(formatCents(cents)).toBe(expected);
  });
});

describe('parseAmountToCents', () => {
  it.each([
    ['10', 1_000],
    ['10,5', 1_050],
    ['10,50', 1_050],
    ['0,01', 1],
    ['1.234,56', 123_456],
    ['1234,56', 123_456],
    ['R$ 25,00', 2_500],
    ['  7  ', 700],
  ])('"%s" → %i centavos', (input, expected) => {
    expect(parseAmountToCents(input)).toBe(expected);
  });

  it.each(['', 'abc', '10.50', '1,234', '1.23', '-5', '10,', ',50', '99999999999999999'])(
    '"%s" não é um valor válido',
    (input) => {
      expect(parseAmountToCents(input)).toBeNull();
    },
  );
});
