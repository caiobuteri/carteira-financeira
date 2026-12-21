import { testConfig } from '../../../../test/support/test-config.js';
import { Cpf } from '../domain/cpf.js';
import { CpfProtector } from './cpf-protector.js';

describe('CpfProtector', () => {
  const protector = new CpfProtector(testConfig());
  const cpf = Cpf.parse('529.982.247-25');

  it('cifra e decifra, sem o CPF aparecer no texto cifrado', () => {
    const encrypted = protector.encrypt(cpf, 'user-1');

    expect(encrypted).toMatch(/^v1\./);
    expect(encrypted).not.toContain(cpf.digits);
    expect(protector.decrypt(encrypted, 'user-1').equals(cpf)).toBe(true);
  });

  it('usa IV aleatório: o mesmo CPF gera cifrados diferentes', () => {
    expect(protector.encrypt(cpf, 'user-1')).not.toBe(protector.encrypt(cpf, 'user-1'));
  });

  it('não decifra um cifrado copiado para outro usuário (AAD)', () => {
    const encrypted = protector.encrypt(cpf, 'user-1');

    expect(() => protector.decrypt(encrypted, 'user-2')).toThrow();
  });

  it('detecta adulteração (GCM é autenticado)', () => {
    const [version, iv, tag, ciphertext] = protector.encrypt(cpf, 'user-1').split('.');
    const tampered = Buffer.from(ciphertext ?? '', 'base64url');
    tampered[0] = (tampered[0] ?? 0) ^ 0xff;

    expect(() =>
      protector.decrypt([version, iv, tag, tampered.toString('base64url')].join('.'), 'user-1'),
    ).toThrow();
  });

  it('blind index é determinístico e depende da chave', () => {
    const other = new CpfProtector(testConfig({ CPF_HMAC_KEY: Buffer.alloc(32, 1).toString('base64') }));

    expect(protector.blindIndex(cpf)).toBe(protector.blindIndex(Cpf.parse('52998224725')));
    expect(protector.blindIndex(cpf)).toMatch(/^[0-9a-f]{64}$/);
    expect(other.blindIndex(cpf)).not.toBe(protector.blindIndex(cpf));
  });
});
