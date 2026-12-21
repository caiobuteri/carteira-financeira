import { describe, expect, it, vi } from 'vitest';
import { ApiError, HttpClient } from './http';

/** URL de qualquer forma que o fetch aceita (string, URL ou Request). */
const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

function json(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Backend falso: aceita só o token vigente e rotaciona a cada renovação. */
function fakeBackend({ refreshSucceeds = true } = {}) {
  let currentToken = 'token-1';
  let refreshes = 0;
  const requests: { url: string; headers: Headers }[] = [];

  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = urlOf(input);
    const headers = new Headers(init.headers);
    requests.push({ url, headers });

    if (url.endsWith('/auth/refresh')) {
      refreshes++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (!refreshSucceeds) return json(401, { code: 'invalid-refresh-token', detail: 'Sessão expirada.' });
      currentToken = `token-${refreshes + 1}`;
      return json(200, { accessToken: currentToken, tokenType: 'Bearer', expiresIn: 900 });
    }
    if (url.endsWith('/auth/login')) {
      return json(401, { code: 'invalid-credentials', detail: 'E-mail ou senha incorretos.' });
    }
    if (headers.get('Authorization') !== `Bearer ${currentToken}`) {
      return json(401, { code: 'invalid-access-token', detail: 'Sessão inválida.' });
    }
    return json(200, { ok: true });
  });

  return {
    fetch,
    requests,
    get refreshes() {
      return refreshes;
    },
  };
}

function clientFor(
  backend: ReturnType<typeof fakeBackend>,
  withRefreshLock = (task: () => Promise<boolean>) => task(),
) {
  return new HttpClient({ fetch: backend.fetch, withRefreshLock });
}

describe('HttpClient', () => {
  it('access token vencido: renova pela sessão (cookie) e repete a requisição uma vez', async () => {
    const backend = fakeBackend();
    const client = clientFor(backend);
    client.setAccessToken('vencido');

    await expect(client.request('/wallet')).resolves.toEqual({ ok: true });

    expect(backend.refreshes).toBe(1);
    expect(backend.requests.map((request) => request.url)).toEqual([
      '/api/v1/wallet',
      '/api/v1/auth/refresh',
      '/api/v1/wallet',
    ]);
  });

  it('várias requisições com token vencido ao mesmo tempo disparam uma única renovação', async () => {
    // Com rotação + detecção de reuso, duas renovações com o mesmo cookie revogariam a sessão.
    const backend = fakeBackend();
    const client = clientFor(backend);
    client.setAccessToken('vencido');

    const results = await Promise.all(Array.from({ length: 5 }, () => client.request('/wallet')));

    expect(results).toEqual(Array.from({ length: 5 }, () => ({ ok: true })));
    expect(backend.refreshes).toBe(1);
  });

  it('a repetição depois da renovação usa a mesma Idempotency-Key', async () => {
    const backend = fakeBackend();
    const client = clientFor(backend);
    client.setAccessToken('vencido');

    await client.request('/transfers', {
      method: 'POST',
      body: { amountCents: 100 },
      idempotencyKey: 'chave-123',
    });

    const transfers = backend.requests.filter((request) => request.url.endsWith('/transfers'));
    expect(transfers.map((request) => request.headers.get('Idempotency-Key'))).toEqual([
      'chave-123',
      'chave-123',
    ]);
  });

  it('renovação recusada: avisa que a sessão acabou e propaga o 401', async () => {
    const backend = fakeBackend({ refreshSucceeds: false });
    const client = clientFor(backend);
    const expired = vi.fn();
    client.onSessionExpired(expired);
    client.setAccessToken('vencido');

    const error = await client.request('/wallet').catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'invalid-access-token' });
    expect(expired).toHaveBeenCalledOnce();
  });

  it('renovação com 429 (limite de tentativas) é falha passageira: a sessão continua', async () => {
    const expired = vi.fn();
    const client = new HttpClient({
      fetch: (input) =>
        Promise.resolve(
          urlOf(input).endsWith('/auth/refresh')
            ? json(429, { code: 'too-many-requests', detail: 'Muitas requisições.' })
            : json(401, { code: 'invalid-access-token' }),
        ),
      withRefreshLock: (task) => task(),
    });
    client.onSessionExpired(expired);

    await expect(client.request('/wallet')).rejects.toMatchObject({ status: 429, code: 'too-many-requests' });
    expect(expired).not.toHaveBeenCalled();
  });

  it('em rota pública, um 401 é resposta (senha errada) e não dispara renovação', async () => {
    const backend = fakeBackend();
    const client = clientFor(backend);

    const error = await client
      .request('/auth/login', { method: 'POST', body: {}, authenticated: false })
      .catch((reason: unknown) => reason);

    expect(error).toMatchObject({
      status: 401,
      code: 'invalid-credentials',
      message: 'E-mail ou senha incorretos.',
    });
    expect(backend.refreshes).toBe(0);
  });

  it('as renovações passam pelo lock entre abas', async () => {
    const backend = fakeBackend();
    const lock = vi.fn((task: () => Promise<boolean>) => task());
    const client = clientFor(backend, lock);
    client.setAccessToken('vencido');

    await client.request('/wallet');

    expect(lock).toHaveBeenCalledOnce();
  });

  it('Problem Details vira ApiError com a mensagem, o código, os campos e o requestId', async () => {
    const client = new HttpClient({
      fetch: () =>
        Promise.resolve(
          json(400, {
            code: 'validation-error',
            detail: 'A requisição contém dados inválidos.',
            errors: [{ field: 'email', message: 'E-mail inválido' }],
            requestId: 'req-1',
          }),
        ),
    });

    const error = (await client.request('/users').catch((reason: unknown) => reason)) as ApiError;

    expect(error.code).toBe('validation-error');
    expect(error.fieldMessage('email')).toBe('E-mail inválido');
    expect(error.fieldMessage('cpf')).toBeUndefined();
    expect(error.requestId).toBe('req-1');
  });

  it('falha de rede vira um ApiError legível', async () => {
    const client = new HttpClient({ fetch: () => Promise.reject(new TypeError('Failed to fetch')) });

    await expect(client.request('/wallet')).rejects.toMatchObject({ status: 0, code: 'network-error' });
  });
});
