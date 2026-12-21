import { validateEnv } from './env.schema.js';

const validEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  CPF_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  CPF_HMAC_KEY: Buffer.alloc(32, 2).toString('base64'),
};

describe('validateEnv', () => {
  it('aplica valores padrão seguros quando só o obrigatório é informado', () => {
    const env = validateEnv(validEnv);

    expect(env.PORT).toBe(3000);
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.REVERSAL_WINDOW_DAYS).toBe(7);
    expect(env.CORS_ORIGINS).toEqual([]);
  });

  it('converte tipos a partir das strings do ambiente', () => {
    const env = validateEnv({
      ...validEnv,
      PORT: '8080',
      LOG_PRETTY: 'true',
      COOKIE_SECURE: 'false',
      CORS_ORIGINS: 'http://a.test, http://b.test ,',
    });

    expect(env.PORT).toBe(8080);
    expect(env.LOG_PRETTY).toBe(true);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('falha no boot quando um segredo obrigatório está ausente', () => {
    const { JWT_ACCESS_SECRET: _omitted, ...withoutSecret } = validEnv;

    expect(() => validateEnv(withoutSecret)).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('exige chave AES de exatamente 32 bytes', () => {
    expect(() =>
      validateEnv({ ...validEnv, CPF_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }),
    ).toThrow(/CPF_ENCRYPTION_KEY/);
  });

  it('não expõe o valor de segredos na mensagem de erro', () => {
    const secret = 'segredo-curto';
    let message = '';
    try {
      validateEnv({ ...validEnv, JWT_ACCESS_SECRET: secret });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('JWT_ACCESS_SECRET');
    expect(message).not.toContain(secret);
  });

  it('rejeita connection string que não seja PostgreSQL', () => {
    expect(() => validateEnv({ ...validEnv, DATABASE_URL: 'mysql://localhost/db' })).toThrow(/DATABASE_URL/);
  });
});
