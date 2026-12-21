import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiClient } from '../support/api-client.js';
import { createTestApp } from '../support/test-app.js';

const FRONTEND_ORIGIN = 'http://localhost:5173';

/** Sobe uma instância com configuração própria e garante que ela seja fechada. */
async function withApp(env: Record<string, string>, run: (api: ApiClient) => Promise<void>): Promise<void> {
  const app = await createTestApp(env);
  try {
    await run(await ApiClient.listen(app));
  } finally {
    await app.close();
  }
}

describe('Segurança da borda HTTP (E2E)', () => {
  let app: NestExpressApplication;
  let api: ApiClient;

  beforeAll(async () => {
    app = await createTestApp({ CORS_ORIGINS: FRONTEND_ORIGIN });
    api = await ApiClient.listen(app);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('headers de segurança (helmet), sem X-Powered-By e sem HSTS fora de TLS', async () => {
    const response = await api.http.get('/health/live').expect(200);

    expect(response.headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'SAMEORIGIN',
      'referrer-policy': 'no-referrer',
      'cross-origin-opener-policy': 'same-origin',
    });
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
    expect(response.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(response.headers['x-powered-by']).toBeUndefined();
    // Em localhost, o navegador guardaria o HSTS e passaria a forçar HTTPS em todo projeto local.
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('atrás de TLS (ENFORCE_HTTPS=true): HSTS e upgrade de requisições para HTTPS', async () => {
    await withApp({ ENFORCE_HTTPS: 'true' }, async (secure) => {
      const response = await secure.http.get('/health/live').expect(200);
      expect(response.headers['strict-transport-security']).toMatch(/max-age=\d+/);
      expect(response.headers['content-security-policy']).toContain('upgrade-insecure-requests');
    });
  });

  it('CORS: só as origens configuradas, com credenciais (o cookie de refresh)', async () => {
    const preflight = (origin: string) =>
      api.http
        .options('/api/v1/auth/refresh')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST');

    const allowed = await preflight(FRONTEND_ORIGIN).expect(204);
    expect(allowed.headers['access-control-allow-origin']).toBe(FRONTEND_ORIGIN);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await preflight('https://site-malicioso.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('corpo acima de 16kb: 413 em Problem Details (não um 500)', async () => {
    const response = await api.http.post('/api/v1/users').send({ name: 'x'.repeat(20_000) });

    expect(response.status).toBe(413);
    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toMatchObject({ status: 413, code: 'payload-too-large' });
  });

  it('JSON malformado: 400 em Problem Details', async () => {
    const response = await api.http
      .post('/api/v1/users')
      .set('Content-Type', 'application/json')
      .send('{"name": ')
      .expect(400);

    expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(response.body).toMatchObject({ status: 400, code: 'bad-request' });
  });

  it('rota inexistente: 404 em Problem Details, com o requestId para achar a requisição no log', async () => {
    const response = await api.http
      .get('/api/v1/nao-existe')
      .set('X-Request-Id', 'req-teste-123')
      .expect(404);

    expect(response.body).toMatchObject({
      status: 404,
      code: 'not-found',
      instance: '/api/v1/nao-existe',
      requestId: 'req-teste-123',
    });
    expect(response.headers['x-request-id']).toBe('req-teste-123');
  });

  it('X-Request-Id fora do padrão é descartado (evita log injection) e substituído por um UUID', async () => {
    const response = await api.http.get('/health/live').set('X-Request-Id', '<script>alert(1)</script>');

    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rate limit no login: passado o limite, 429 em Problem Details com Retry-After', async () => {
    await withApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_STRICT_PER_MINUTE: '3' }, async (limited) => {
      const attempt = () =>
        limited.http.post('/api/v1/auth/login').send({ email: 'alguem@example.com', password: 'chute-123' });

      for (let index = 0; index < 3; index++) expect((await attempt()).status).toBe(401);
      const blocked = await attempt();

      expect(blocked.status).toBe(429);
      expect(blocked.body).toMatchObject({ status: 429, code: 'too-many-requests' });
      expect(blocked.headers['retry-after']).toMatch(/^\d+$/);
      // O limite estrito é da rota de login: o resto da API segue no limite padrão.
      await limited.http.get('/health/live').expect(200);
    });
  });

  it('health checks públicos e fora do prefixo /api (para o orquestrador)', async () => {
    await api.http.get('/health/live').expect(200);
    const ready = await api.http.get('/health/ready').expect(200);
    expect(ready.body).toMatchObject({ status: 'ok', info: { database: { status: 'up' } } });
  });
});
