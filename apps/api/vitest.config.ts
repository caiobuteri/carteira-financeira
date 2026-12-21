import { defineConfig } from 'vitest/config';

/** Testes unitários: rápidos, sem banco nem rede (ficam ao lado do código, *.spec.ts). */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts'],
    setupFiles: ['./test/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/generated/**', 'src/main.ts', 'src/worker.ts', 'src/**/*.module.ts', 'src/**/*.spec.ts'],
      reporter: ['text-summary', 'html', 'lcov'],
    },
  },
});
