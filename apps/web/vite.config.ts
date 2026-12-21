import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Em desenvolvimento o Vite faz o papel do nginx: /api vai para a API na mesma origem.
    // Assim o cookie de refresh (SameSite=Strict, Path=/api/v1/auth) funciona sem CORS.
    proxy: { '/api': 'http://localhost:3000' },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
