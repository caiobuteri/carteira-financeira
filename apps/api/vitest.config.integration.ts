import { defineConfig } from 'vitest/config';

/**
 * Testes de integração: casos de uso e infraestrutura contra PostgreSQL e RabbitMQ
 * reais (Testcontainers). Cobrem o que mock nenhum prova: locks, constraints,
 * triggers, SKIP LOCKED, publisher confirms, dead-lettering.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    name: 'integration',
    globals: true,
    root: './',
    include: ['test/integration/**/*.int-spec.ts'],
    globalSetup: ['./test/integration/global-setup.ts'],
    setupFiles: ['./test/setup.ts'],
    // As suítes dividem o mesmo banco e o mesmo broker: um arquivo por vez.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
