import { defineConfig } from 'vitest/config';

/**
 * Testes E2E: a API inteira por HTTP (supertest), com a mesma configuração do main.ts,
 * contra um PostgreSQL real (Testcontainers). Exercitam o contrato que o cliente vê:
 * status, corpo, headers, cookies e erros no formato Problem Details.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    name: 'e2e',
    globals: true,
    root: './',
    include: ['test/e2e/**/*.e2e-spec.ts'],
    globalSetup: ['./test/e2e/global-setup.ts'],
    setupFiles: ['./test/setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
