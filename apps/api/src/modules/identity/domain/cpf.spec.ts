import { Cpf } from './cpf.js';
import { InvalidCpfError } from './identity.errors.js';

describe('Cpf', () => {
  it.each(['529.982.247-25', '52998224725', ' 529.982.247-25 '])('aceita %s', (raw) => {
    expect(Cpf.parse(raw).digits).toBe('52998224725');
  });

  it.each([
    ['dígito verificador errado', '529.982.247-26'],
    ['sequência repetida', '111.111.111-11'],
    ['tamanho errado', '5299822472'],
    ['letras', '529.982.247-2a'],
    ['pontuação fora do lugar', '5299.82.247-25'],
  ])('rejeita %s', (_case, raw) => {
    expect(Cpf.isValid(raw)).toBe(false);
    expect(() => Cpf.parse(raw)).toThrow(InvalidCpfError);
  });

  it('mascara os dígitos nas pontas, inclusive ao virar string ou JSON', () => {
    const cpf = Cpf.parse('529.982.247-25');

    expect(cpf.masked()).toBe('***.982.247-**');
    expect(String(cpf)).toBe('***.982.247-**');
    expect(JSON.stringify({ cpf })).toBe('{"cpf":"***.982.247-**"}');
  });
});
