import { AppConfig } from '../../src/config/app-config.js';
import { validateEnv } from '../../src/config/env.schema.js';

/** Configuração válida para testes; segredos fixos e sem valor fora daqui. */
export const TEST_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  JWT_ACCESS_SECRET: 'test-secret-with-at-least-32-characters!!',
  CPF_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  CPF_HMAC_KEY: Buffer.alloc(32, 9).toString('base64'),
  LOG_LEVEL: 'silent',
  RATE_LIMIT_ENABLED: 'false',
  SWAGGER_ENABLED: 'false',
  COOKIE_SECURE: 'false',
};

export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return new AppConfig(validateEnv({ ...TEST_ENV, ...overrides }));
}
