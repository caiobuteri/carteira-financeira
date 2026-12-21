import { formatBrl } from './currency.js';

describe('formatBrl', () => {
  it.each([
    [0, 'R$ 0,00'],
    [7, 'R$ 0,07'],
    [100, 'R$ 1,00'],
    [123456789, 'R$ 1.234.567,89'],
    [-2550, '-R$ 25,50'],
    [9_007_199_254_740_991n, 'R$ 90.071.992.547.409,91'],
  ])('%s centavos → %s', (cents, expected) => {
    expect(formatBrl(cents)).toBe(expected);
  });
});
