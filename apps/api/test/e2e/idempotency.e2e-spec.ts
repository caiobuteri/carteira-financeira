import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiClient } from '../support/api-client.js';
import { createTestApp } from '../support/test-app.js';

const REPLAYED = 'idempotent-replayed';

describe('Idempotência nas rotas que movem dinheiro (E2E)', () => {
  let app: NestExpressApplication;
  let api: ApiClient;

  beforeAll(async () => {
    app = await createTestApp();
    api = await ApiClient.listen(app);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('a Idempotency-Key é obrigatória e tem formato definido', async () => {
    const maria = await api.newSession();

    const missing = await api.http
      .post('/api/v1/deposits')
      .auth(maria.accessToken, { type: 'bearer' })
      .send({ amountCents: 100 })
      .expect(400);
    expect(missing.body.code).toBe('idempotency-key-required');

    for (const key of ['curta', 'tem espaço no meio']) {
      const invalid = await api.post(maria, '/api/v1/deposits', { amountCents: 100 }, key).expect(400);
      expect(invalid.body.code).toBe('idempotency-key-invalid');
    }
    expect(await api.balanceOf(maria)).toBe(10_000);
  });

  it('repetir com a mesma chave devolve a resposta original, sem executar de novo', async () => {
    const maria = await api.newSession();
    const key = randomUUID();

    const first = await api.post(maria, '/api/v1/deposits', { amountCents: 2_500 }, key).expect(201);
    const replay = await api.post(maria, '/api/v1/deposits', { amountCents: 2_500 }, key).expect(201);

    expect(first.headers[REPLAYED]).toBeUndefined();
    expect(replay.headers[REPLAYED]).toBe('true');
    expect(replay.body).toEqual(first.body);
    expect(await api.balanceOf(maria)).toBe(12_500);
  });

  it('a mesma chave com outro corpo é recusada (422): não vale para outra operação', async () => {
    const maria = await api.newSession();
    const key = randomUUID();
    await api.post(maria, '/api/v1/deposits', { amountCents: 100 }, key).expect(201);

    const reused = await api.post(maria, '/api/v1/deposits', { amountCents: 200 }, key).expect(422);

    expect(reused.body.code).toBe('idempotency-key-reused');
    expect(await api.balanceOf(maria)).toBe(10_100);
  });

  it('os mesmos campos em outra ordem são a mesma requisição (hash do JSON canônico)', async () => {
    const alice = await api.newSession('Alice');
    const bob = await api.newSession('Bob');
    const key = randomUUID();

    await api
      .post(
        alice,
        '/api/v1/transfers',
        { recipient: bob.credentials.email, amountCents: 300, description: 'Café' },
        key,
      )
      .expect(201);
    const replay = await api
      .post(
        alice,
        '/api/v1/transfers',
        { description: 'Café', amountCents: 300, recipient: bob.credentials.email },
        key,
      )
      .expect(201);

    expect(replay.headers[REPLAYED]).toBe('true');
    expect(await api.balanceOf(alice)).toBe(9_700);
  });

  it('a chave é por usuário: a mesma chave usada por outra pessoa é uma operação independente', async () => {
    const alice = await api.newSession();
    const bob = await api.newSession();
    const key = randomUUID();

    await api.post(alice, '/api/v1/deposits', { amountCents: 100 }, key).expect(201);
    const other = await api.post(bob, '/api/v1/deposits', { amountCents: 100 }, key).expect(201);

    expect(other.headers[REPLAYED]).toBeUndefined();
    expect(await api.balanceOf(alice)).toBe(10_100);
    expect(await api.balanceOf(bob)).toBe(10_100);
  });

  it('falha não fica memorizada: depois de um 422, a mesma chave pode dar certo', async () => {
    const alice = await api.newSession('Alice');
    const bob = await api.newSession('Bob');
    const key = randomUUID();
    const body = { recipient: bob.credentials.email, amountCents: 15_000 };

    const refused = await api.post(alice, '/api/v1/transfers', body, key).expect(422);
    expect(refused.body.code).toBe('insufficient-funds');

    await api.post(alice, '/api/v1/deposits', { amountCents: 10_000 }).expect(201);
    const retry = await api.post(alice, '/api/v1/transfers', body, key).expect(201);

    expect(retry.headers[REPLAYED]).toBeUndefined();
    expect(await api.balanceOf(alice)).toBe(5_000);
  });

  it('requisições simultâneas com a mesma chave executam a operação uma única vez', async () => {
    const alice = await api.newSession('Alice');
    const bob = await api.newSession('Bob');
    const key = randomUUID();

    // Um cliente que reenvia por timeout enquanto a primeira tentativa ainda está em andamento.
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        api.post(alice, '/api/v1/transfers', { recipient: bob.credentials.email, amountCents: 1_000 }, key),
      ),
    );

    expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(responses.map((response) => response.body.transaction.id)).size).toBe(1);
    expect(responses.filter((response) => response.headers[REPLAYED] === 'true')).toHaveLength(4);
    expect(await api.balanceOf(alice)).toBe(9_000);
    expect(await api.balanceOf(bob)).toBe(11_000);
  });

  it('simultâneas com a mesma chave e corpos diferentes: uma vence e a outra recebe 422', async () => {
    const maria = await api.newSession();
    const key = randomUUID();

    const [small, large] = await Promise.all([
      api.post(maria, '/api/v1/deposits', { amountCents: 100 }, key),
      api.post(maria, '/api/v1/deposits', { amountCents: 200 }, key),
    ]);

    expect([small.status, large.status].sort((a, b) => a - b)).toEqual([201, 422]);
    const winner = small.status === 201 ? 100 : 200;
    expect(await api.balanceOf(maria)).toBe(10_000 + winner);
  });
});
